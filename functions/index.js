'use strict';

const crypto = require('node:crypto');
const admin = require('firebase-admin');
const { setGlobalOptions } = require('firebase-functions/v2');
const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret } = require('firebase-functions/params');

admin.initializeApp();
setGlobalOptions({ region: 'asia-east1', maxInstances: 5 });

const db = admin.firestore();
const LINE_CHANNEL_SECRET = defineSecret('LINE_CHANNEL_SECRET');
const LINE_CHANNEL_ACCESS_TOKEN = defineSecret('LINE_CHANNEL_ACCESS_TOKEN');
const DEFAULT_LINE_CHANNELS = {
  questionReplies: true,
  questionComments: true,
  directMessages: true,
  systemAnnouncements: true,
};

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

async function assertActiveStudent(uid) {
  const userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists) throw new HttpsError('not-found', '找不到使用者資料。');
  const profile = userSnap.data();
  if (profile.role !== 'student' || profile.status !== 'active') {
    throw new HttpsError('permission-denied', '此功能僅開放有效的學生帳號。');
  }
  return profile;
}

async function lineApi(path, payload, token) {
  const response = await fetch(`https://api.line.me${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`LINE API ${response.status}: ${body.slice(0, 500)}`);
  }
  return body ? JSON.parse(body) : {};
}

async function replyToLine(replyToken, text, token) {
  if (!replyToken) return;
  await lineApi('/v2/bot/message/reply', {
    replyToken,
    messages: [{ type: 'text', text: String(text).slice(0, 4500) }],
  }, token);
}

async function pushLineMessage(lineUserId, text, token) {
  await lineApi('/v2/bot/message/push', {
    to: lineUserId,
    messages: [{ type: 'text', text: String(text).slice(0, 4500) }],
  }, token);
}

// 學生登入後產生一次性連結碼；原始碼只回傳給本人，Firestore 只保存雜湊。
exports.createLineLinkCode = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '請先登入。');
  await assertActiveStudent(request.auth.uid);

  const code = crypto.randomBytes(24).toString('base64url');
  const codeHash = sha256(code);
  const now = Date.now();
  await db.collection('lineLinkCodes').doc(codeHash).set({
    uid: request.auth.uid,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    expiresAt: admin.firestore.Timestamp.fromMillis(now + 10 * 60 * 1000),
  });

  return { code, expiresInSeconds: 600 };
});

// 測試按鈕：只會傳送給目前登入者已連結的 LINE 帳號。
exports.sendLineTestNotification = onCall(
  { secrets: [LINE_CHANNEL_ACCESS_TOKEN] },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', '請先登入。');
    await assertActiveStudent(request.auth.uid);

    const connectionRef = db.doc(`users/${request.auth.uid}/notificationChannels/line`);
    const connectionSnap = await connectionRef.get();
    if (!connectionSnap.exists || !connectionSnap.data().lineUserId) {
      throw new HttpsError('failed-precondition', '尚未連結 LINE，請先完成連結。');
    }

    try {
      await pushLineMessage(
        connectionSnap.data().lineUserId,
        'Uschool 通知測試成功！\n你的 LINE 已經與學生帳號連結。',
        LINE_CHANNEL_ACCESS_TOKEN.value(),
      );
      return { sent: true };
    } catch (error) {
      console.error('LINE 測試訊息失敗：', error);
      throw new HttpsError('unavailable', 'LINE 訊息傳送失敗，請確認官方帳號好友狀態及後端憑證。');
    }
  },
);

exports.unlinkLine = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', '請先登入。');
  await assertActiveStudent(request.auth.uid);

  const connectionRef = db.doc(`users/${request.auth.uid}/notificationChannels/line`);
  await db.runTransaction(async (transaction) => {
    const connectionSnap = await transaction.get(connectionRef);
    if (!connectionSnap.exists) return;
    const lineUserId = connectionSnap.data().lineUserId;
    if (lineUserId) {
      transaction.delete(db.collection('lineUserMappings').doc(lineUserId));
    }
    transaction.delete(connectionRef);
  });
  return { unlinked: true };
});

async function processAccountLinkEvent(event, accessToken) {
  const lineUserId = event.source?.userId;
  const replyToken = event.replyToken;
  if (!lineUserId) {
    await replyToLine(replyToken, '目前只支援個人 LINE 帳號連結。', accessToken);
    return;
  }

  const text = event.message?.type === 'text' ? event.message.text.trim() : '';
  const match = text.match(/^LINK\s+([A-Za-z0-9_-]{20,80})$/i);
  if (!match) {
    await replyToLine(
      replyToken,
      '要連結 Uschool，請先在學生專區的「帳號設定」產生連結碼，再傳送：LINK 你的連結碼',
      accessToken,
    );
    return;
  }

  const codeHash = sha256(match[1]);
  const codeRef = db.collection('lineLinkCodes').doc(codeHash);
  const mappingRef = db.collection('lineUserMappings').doc(lineUserId);
  let linkedUid = null;

  try {
    await db.runTransaction(async (transaction) => {
      const [codeSnap, mappingSnap] = await Promise.all([
        transaction.get(codeRef),
        transaction.get(mappingRef),
      ]);
      if (!codeSnap.exists) throw new Error('連結碼不存在或已使用。');
      const codeData = codeSnap.data();
      if (!codeData.expiresAt || codeData.expiresAt.toMillis() < Date.now()) {
        throw new Error('連結碼已過期，請回到 Uschool 重新產生。');
      }
      if (mappingSnap.exists && mappingSnap.data().uid !== codeData.uid) {
        throw new Error('這個 LINE 帳號已經連結其他 Uschool 帳號。請先解除原本連結。');
      }

      linkedUid = codeData.uid;
      const connectionRef = db.doc(`users/${linkedUid}/notificationChannels/line`);
      const oldConnectionSnap = await transaction.get(connectionRef);
      const oldLineUserId = oldConnectionSnap.exists ? oldConnectionSnap.data().lineUserId : null;
      if (oldLineUserId && oldLineUserId !== lineUserId) {
        transaction.delete(db.collection('lineUserMappings').doc(oldLineUserId));
      }
      transaction.set(connectionRef, {
        lineUserId,
        linkedAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, { merge: true });
      transaction.set(mappingRef, {
        uid: linkedUid,
        linkedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      transaction.delete(codeRef);
    });
  } catch (error) {
    await replyToLine(replyToken, error.message || '連結失敗，請回到 Uschool 重新產生連結碼。', accessToken);
    return;
  }

  await replyToLine(replyToken, 'Uschool LINE 連結成功！之後有新的提問留言時，你就能收到通知。', accessToken);
}

// LINE Webhook：驗證 LINE 簽章後才處理事件。
exports.lineWebhook = onRequest(
  { secrets: [LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN], maxInstances: 5 },
  async (req, res) => {
    if (req.method !== 'POST') return res.status(405).send('Method Not Allowed');

    const signature = req.get('x-line-signature') || '';
    const rawBody = req.rawBody;
    if (!Buffer.isBuffer(rawBody)) {
      return res.status(400).send('Missing raw request body');
    }
    const expected = crypto
      .createHmac('sha256', LINE_CHANNEL_SECRET.value())
      .update(rawBody)
      .digest('base64');

    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expected);
    if (signatureBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)) {
      return res.status(401).send('Invalid signature');
    }

    try {
      const events = Array.isArray(req.body?.events) ? req.body.events : [];
      for (const event of events) {
        if (event.type === 'follow') {
          await replyToLine(
            event.replyToken,
            '歡迎加入 Uschool！請登入學生專區，開啟「帳號設定」並產生 LINE 連結碼，再依照頁面指示完成連結。',
            LINE_CHANNEL_ACCESS_TOKEN.value(),
          );
        } else if (event.type === 'message' && event.message?.type === 'text') {
          await processAccountLinkEvent(event, LINE_CHANNEL_ACCESS_TOKEN.value());
        }
      }
      return res.status(200).send('OK');
    } catch (error) {
      console.error('處理 LINE Webhook 失敗：', error);
      return res.status(200).send('Webhook received');
    }
  },
);

async function dispatchNotification({ eventId, recipientUid, type, title, body, questionId }) {
  if (!recipientUid) return;
  const notificationRef = db.doc(`users/${recipientUid}/notifications/${eventId}`);
  const markerRef = db.collection('notificationDeliveryMarkers').doc(eventId);

  const shouldProcess = await db.runTransaction(async (transaction) => {
    const markerSnap = await transaction.get(markerRef);
    if (markerSnap.exists) {
      const status = markerSnap.data().status;
      if (status === 'sent' || status === 'stored_only' || status === 'processing') return false;
      transaction.update(markerRef, {
        status: 'processing',
        retryAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return true;
    }
    transaction.create(markerRef, {
      recipientUid,
      type,
      status: 'processing',
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    transaction.set(notificationRef, {
      type,
      title,
      body,
      questionId: questionId || null,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (!shouldProcess) return;

  try {
    const [connectionSnap, preferenceSnap] = await Promise.all([
      db.doc(`users/${recipientUid}/notificationChannels/line`).get(),
      db.doc(`users/${recipientUid}/notificationSettings/line`).get(),
    ]);
    const lineUserId = connectionSnap.exists ? connectionSnap.data().lineUserId : null;
    const channels = preferenceSnap.exists
      ? { ...DEFAULT_LINE_CHANNELS, ...(preferenceSnap.data().channels || {}) }
      : DEFAULT_LINE_CHANNELS;

    if (lineUserId && channels[type]) {
      await pushLineMessage(
        lineUserId,
        `【Uschool 通知】\n${title}\n${body}`,
        LINE_CHANNEL_ACCESS_TOKEN.value(),
      );
      await markerRef.update({ status: 'sent', sentAt: admin.firestore.FieldValue.serverTimestamp() });
    } else {
      await markerRef.update({ status: 'stored_only', completedAt: admin.firestore.FieldValue.serverTimestamp() });
    }
  } catch (error) {
    console.error('通知傳送失敗：', error);
    await markerRef.update({ status: 'failed', error: String(error.message || error).slice(0, 500) });
    // 站內通知仍已保存；把錯誤回報給 Firestore trigger，讓 retry:true 有機會重試 LINE 推播。
    throw error;
  }
}

// 同學新增留言：通知該題提問者；留言者本人不會收到自己的留言通知。
exports.notifyOnQuestionComment = onDocumentCreated(
  {
    document: 'questions/{questionId}/comments/{commentId}',
    secrets: [LINE_CHANNEL_ACCESS_TOKEN],
    retry: true,
  },
  async (event) => {
    const comment = event.data?.data();
    if (!comment) return;
    const questionSnap = await db.doc(`questions/${event.params.questionId}`).get();
    if (!questionSnap.exists) return;
    const question = questionSnap.data();
    const recipientUid = question.authorId;
    if (!recipientUid || recipientUid === comment.authorId) return;

    await dispatchNotification({
      eventId: `comment_${event.id}`,
      recipientUid,
      type: 'questionComments',
      title: '你的提問收到新留言',
      body: question.title || '有人在你的提問下留言。',
      questionId: event.params.questionId,
    });
  },
);

// 教師端開放建立 replies 子文件後，這個觸發器會通知提問者。
exports.notifyOnTeacherReply = onDocumentCreated(
  {
    document: 'questions/{questionId}/replies/{replyId}',
    secrets: [LINE_CHANNEL_ACCESS_TOKEN],
    retry: true,
  },
  async (event) => {
    const reply = event.data?.data();
    if (!reply) return;
    const questionSnap = await db.doc(`questions/${event.params.questionId}`).get();
    if (!questionSnap.exists) return;
    const question = questionSnap.data();
    if (!question.authorId || question.authorId === reply.authorId) return;

    await dispatchNotification({
      eventId: `reply_${event.id}`,
      recipientUid: question.authorId,
      type: 'questionReplies',
      title: '你的提問收到教師回覆',
      body: question.title || '教師已回覆你的提問。',
      questionId: event.params.questionId,
    });
  },
);

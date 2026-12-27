/**
 * Uschool 校園知識交流平台 - Email verification + queue (MVP)
 * Runs as the dedicated Google account through an installable time trigger.
 * No public Apps Script Web App endpoint is used.
 *
 * IMPORTANT: Set FIREBASE_PROJECT_ID before running.
 */

const CONFIG = Object.freeze({
  FIREBASE_PROJECT_ID: "uschool-qa-platform",
  QUOTA_PATH: "systemSettings/emailRegistrationQuota",
  QUEUE_COLLECTION: "emailNotificationQueue",
  SECRET_COLLECTION: "emailVerificationSecrets",
  SUBMISSION_COLLECTION: "emailVerificationSubmissions",
  USERS_COLLECTION: "users",
  SENDER_NAME: "Uschool 校園知識交流平台通知",
  REGISTRATION_CODE_TTL_MINUTES: 10,
  MAX_CODE_ATTEMPTS: 5,
  MAX_RESENDS: 3,
  RESEND_COOLDOWN_SECONDS: 60,
  MAX_JOBS_PER_RUN: 12,
  MAX_SUBMISSIONS_PER_RUN: 50,
  PROCESSING_LEASE_MINUTES: 5,
  GENERAL_EMAIL_RESERVE: 20
});

/** Run once manually after setting the project ID and granting IAM access. */
function testFirestoreConnection() {
  assertConfiguration_();
  const quota = fsGet_(CONFIG.QUOTA_PATH);
  if (!quota) {
    throw new Error("找不到 systemSettings/emailRegistrationQuota 文件。");
  }
  Logger.log("Firestore connection OK");
  Logger.log("Project ID: " + CONFIG.FIREBASE_PROJECT_ID);
  Logger.log("Remaining registration slots: " + quota.remainingRegistrations);
  Logger.log("Maximum registration slots: " + quota.maxRegistrations);
  Logger.log("Registration resetAt: " + quota.resetAt);
  Logger.log("MailApp remaining recipients: " + MailApp.getRemainingDailyQuota());
  return true;
}

/** Run once manually to install one recurring trigger. */
function installEmailQueueTrigger() {
  const existing = ScriptApp.getProjectTriggers().filter(function (trigger) {
    return trigger.getHandlerFunction() === "processEmailQueue";
  });

  if (existing.length === 0) {
    ScriptApp.newTrigger("processEmailQueue").timeBased().everyMinutes(1).create();
    Logger.log("已建立每分鐘一次的郵件佇列觸發器。");
  } else {
    Logger.log("郵件佇列觸發器已存在，沒有重複建立。");
  }
}

/** Optional: stop automatic queue processing. */
function removeEmailQueueTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === "processEmailQueue") {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  Logger.log("已移除 processEmailQueue 觸發器。");
}

/** Main queue worker. Triggered every minute. */
function processEmailQueue() {
  assertConfiguration_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    Logger.log("另一個佇列工作正在執行，本次略過。");
    return;
  }

  try {
    ensureCodePepper_();
    let quota = getAndRefreshRegistrationQuota_();

    processVerificationSubmissions_();

    const jobs = listCollection_(CONFIG.QUEUE_COLLECTION)
      .filter(function (job) {
        return isJobReady_(job);
      })
      .sort(function (a, b) {
        const priorityA = Number(a.priority || priorityForType_(a.type));
        const priorityB = Number(b.priority || priorityForType_(b.type));
        if (priorityA !== priorityB) return priorityA - priorityB;
        return toMillis_(a.createdAt) - toMillis_(b.createdAt);
      })
      .slice(0, CONFIG.MAX_JOBS_PER_RUN);

    jobs.forEach(function (job) {
      try {
        if (job.type === "registration_verification") {
          quota = processInitialRegistrationEmail_(job, quota);
        } else if (job.type === "registration_verification_resend") {
          processRegistrationResend_(job, quota);
        } else if (job.type === "notification") {
          processGeneralNotification_(job, quota);
        } else {
          patchDoc_(CONFIG.QUEUE_COLLECTION + "/" + job.__id, {
            status: "failed",
            lastError: "不支援的郵件任務類型",
            updatedAt: new Date()
          });
        }
      } catch (error) {
        handleJobError_(job, error);
      }
    });

    // Process submissions again so a newly sent / recently verified code is not delayed unnecessarily.
    processVerificationSubmissions_();
  } finally {
    lock.releaseLock();
  }
}

function processInitialRegistrationEmail_(job, quota) {
  const jobPath = CONFIG.QUEUE_COLLECTION + "/" + job.__id;
  const uid = String(job.uid || "");
  const recipient = normalizeEmail_(job.recipient);

  if (!uid || !isValidEmail_(recipient)) {
    patchDoc_(jobPath, { status: "failed", lastError: "缺少 UID 或收件信箱格式錯誤", updatedAt: new Date() });
    return quota;
  }

  if (Number(quota.remainingRegistrations) <= 0) {
    patchDoc_(jobPath, {
      status: "waiting_registration_quota",
      lastError: "本期首次註冊驗證名額已用完",
      updatedAt: new Date()
    });
    return quota;
  }

  if (MailApp.getRemainingDailyQuota() < 1) {
    patchDoc_(jobPath, { status: "waiting_mail_quota", lastError: "Apps Script 郵件額度暫時不足", updatedAt: new Date() });
    return quota;
  }

  const user = fsGet_(CONFIG.USERS_COLLECTION + "/" + uid);
  if (!user || user.status !== "pendingEmailVerification" || normalizeEmail_(user.email) !== recipient) {
    patchDoc_(jobPath, { status: "failed", lastError: "找不到相符的待驗證學生資料", updatedAt: new Date() });
    return quota;
  }

  const previousSecret = fsGet_(CONFIG.SECRET_COLLECTION + "/" + uid);
  if (previousSecret && previousSecret.status === "verified") {
    patchDoc_(jobPath, { status: "verification_completed", updatedAt: new Date() });
    return quota;
  }
  if (previousSecret && previousSecret.status !== "send_failed") {
    patchDoc_(jobPath, {
      status: "failed",
      lastError: "此帳號已有驗證碼紀錄，請使用重新寄送功能，不重複扣首次註冊名額",
      updatedAt: new Date()
    });
    return quota;
  }

  markProcessing_(job);
  const now = new Date();
  const code = generateVerificationCode_();
  const expiresAt = new Date(now.getTime() + CONFIG.REGISTRATION_CODE_TTL_MINUTES * 60000);
  const secret = {
    uid: uid,
    email: recipient,
    codeHash: hashCode_(uid, code),
    expiresAt: expiresAt,
    attempts: 0,
    resendCount: 0,
    lastSentAt: now,
    status: "pending",
    queueJobId: job.__id,
    createdAt: now,
    updatedAt: now
  };

  fsSet_(CONFIG.SECRET_COLLECTION + "/" + uid, secret);
  MailApp.sendEmail({
    to: recipient,
    subject: "【Uschool 校園知識交流平台】註冊電子郵件驗證碼",
    body: buildVerificationEmailText_(code),
    htmlBody: buildVerificationEmailHtml_(code),
    name: CONFIG.SENDER_NAME
  });

  quota.remainingRegistrations = Math.max(0, Number(quota.remainingRegistrations) - 1);
  quota.updatedAt = now;
  patchDoc_(CONFIG.QUOTA_PATH, {
    remainingRegistrations: quota.remainingRegistrations,
    updatedAt: now
  });

  patchDoc_(jobPath, {
    status: "sent",
    sentAt: now,
    expiresAt: expiresAt,
    attempts: Number(job.attempts || 0) + 1,
    lastError: "",
    updatedAt: now
  });

  Logger.log("已寄出註冊驗證信：" + maskEmail_(recipient));
  return quota;
}

function processRegistrationResend_(job, quota) {
  const jobPath = CONFIG.QUEUE_COLLECTION + "/" + job.__id;
  const uid = String(job.uid || "");
  const recipient = normalizeEmail_(job.recipient);
  const secret = uid ? fsGet_(CONFIG.SECRET_COLLECTION + "/" + uid) : null;

  if (!secret || secret.status === "verified") {
    patchDoc_(jobPath, { status: "failed", lastError: "目前沒有可重新寄送的待驗證郵件", updatedAt: new Date() });
    return;
  }
  if (!isValidEmail_(recipient) || recipient !== normalizeEmail_(secret.email)) {
    patchDoc_(jobPath, { status: "failed", lastError: "重寄收件信箱不一致", updatedAt: new Date() });
    return;
  }
  if (Number(secret.resendCount || 0) >= CONFIG.MAX_RESENDS) {
    patchDoc_(jobPath, { status: "failed", lastError: "已達重新寄送次數上限", updatedAt: new Date() });
    return;
  }

  const now = new Date();
  const lastSent = asDate_(secret.lastSentAt);
  const elapsedSeconds = lastSent ? (now.getTime() - lastSent.getTime()) / 1000 : Infinity;
  if (elapsedSeconds < CONFIG.RESEND_COOLDOWN_SECONDS) {
    patchDoc_(jobPath, {
      status: "waiting_cooldown",
      retryAfter: new Date(lastSent.getTime() + CONFIG.RESEND_COOLDOWN_SECONDS * 1000),
      lastError: "重新寄送冷卻時間尚未結束",
      updatedAt: now
    });
    return;
  }

  if (MailApp.getRemainingDailyQuota() <= Number(quota.remainingRegistrations || 0)) {
    patchDoc_(jobPath, { status: "waiting_mail_quota", lastError: "保留註冊名額後，暫無一般郵件可用額度", updatedAt: now });
    return;
  }

  markProcessing_(job);
  const code = generateVerificationCode_();
  const expiresAt = new Date(now.getTime() + CONFIG.REGISTRATION_CODE_TTL_MINUTES * 60000);
  MailApp.sendEmail({
    to: recipient,
    subject: "【Uschool 校園知識交流平台】重新寄送註冊驗證碼",
    body: buildVerificationEmailText_(code),
    htmlBody: buildVerificationEmailHtml_(code),
    name: CONFIG.SENDER_NAME
  });

  patchDoc_(CONFIG.SECRET_COLLECTION + "/" + uid, {
    codeHash: hashCode_(uid, code),
    expiresAt: expiresAt,
    attempts: 0,
    resendCount: Number(secret.resendCount || 0) + 1,
    lastSentAt: now,
    status: "pending",
    queueJobId: job.__id,
    updatedAt: now
  });
  patchDoc_(jobPath, { status: "sent", sentAt: now, expiresAt: expiresAt, lastError: "", updatedAt: now });
  Logger.log("已重新寄送驗證信：" + maskEmail_(recipient));
}

function processGeneralNotification_(job, quota) {
  const jobPath = CONFIG.QUEUE_COLLECTION + "/" + job.__id;
  const recipient = normalizeEmail_(job.recipient);
  const subject = String(job.subject || "").trim().slice(0, 140);
  const body = String(job.body || "").trim().slice(0, 8000);

  if (!isValidEmail_(recipient) || !subject || !body) {
    patchDoc_(jobPath, { status: "failed", lastError: "一般通知缺少有效收件者、主旨或內文", updatedAt: new Date() });
    return;
  }

  const reserve = Math.max(0, Number(quota.remainingRegistrations || 0));
  if (MailApp.getRemainingDailyQuota() <= reserve) {
    patchDoc_(jobPath, { status: "waiting_mail_quota", lastError: "已保留首次註冊驗證額度，普通通知暫緩", updatedAt: new Date() });
    return;
  }

  markProcessing_(job);
  MailApp.sendEmail({ to: recipient, subject: subject, body: body, name: CONFIG.SENDER_NAME });
  patchDoc_(jobPath, { status: "sent", sentAt: new Date(), lastError: "", updatedAt: new Date() });
}

function processVerificationSubmissions_() {
  const submissions = listCollection_(CONFIG.SUBMISSION_COLLECTION)
    .filter(function (item) { return item.status === "pending"; })
    .sort(function (a, b) { return toMillis_(a.submittedAt) - toMillis_(b.submittedAt); })
    .slice(0, CONFIG.MAX_SUBMISSIONS_PER_RUN);

  submissions.forEach(function (submission) {
    try {
      const submissionPath = CONFIG.SUBMISSION_COLLECTION + "/" + submission.__id;
      const uid = String(submission.uid || "");
      const code = String(submission.code || "").trim();
      if (!uid || !/^\d{8}$/.test(code)) {
        patchDoc_(submissionPath, { code: "", status: "invalid", resultMessage: "驗證碼格式不正確", processedAt: new Date() });
        return;
      }

      const secretPath = CONFIG.SECRET_COLLECTION + "/" + uid;
      const secret = fsGet_(secretPath);
      if (!secret) {
        patchDoc_(submissionPath, { code: "", status: "not_ready", resultMessage: "驗證信尚未寄出，請稍後再試", processedAt: new Date() });
        return;
      }
      if (secret.status === "verified") {
        patchDoc_(submissionPath, { code: "", status: "verified", resultMessage: "電子郵件已完成驗證", processedAt: new Date() });
        return;
      }
      if (secret.status === "locked" || Number(secret.attempts || 0) >= CONFIG.MAX_CODE_ATTEMPTS) {
        patchDoc_(submissionPath, { code: "", status: "locked", resultMessage: "驗證錯誤次數已達上限，請重新寄送驗證碼", processedAt: new Date() });
        return;
      }

      const expiresAt = asDate_(secret.expiresAt);
      if (!expiresAt || expiresAt.getTime() < Date.now()) {
        patchDoc_(submissionPath, { code: "", status: "expired", resultMessage: "驗證碼已過期，請重新寄送", processedAt: new Date() });
        return;
      }

      if (hashCode_(uid, code) === String(secret.codeHash || "")) {
        const user = fsGet_(CONFIG.USERS_COLLECTION + "/" + uid);
        if (!user || user.status !== "pendingEmailVerification" || normalizeEmail_(user.email) !== normalizeEmail_(secret.email)) {
          patchDoc_(submissionPath, { code: "", status: "failed", resultMessage: "找不到相符的待驗證帳號，請聯絡管理員", processedAt: new Date() });
          return;
        }

        const now = new Date();
        patchDoc_(CONFIG.USERS_COLLECTION + "/" + uid, {
          status: "active",
          emailVerified: true,
          emailVerifiedAt: now
        });
        patchDoc_(secretPath, { status: "verified", verifiedAt: now, updatedAt: now });
        if (secret.queueJobId) {
          patchDoc_(CONFIG.QUEUE_COLLECTION + "/" + secret.queueJobId, {
            status: "verification_completed",
            verifiedAt: now,
            updatedAt: now
          });
        }
        patchDoc_(submissionPath, { code: "", status: "verified", resultMessage: "驗證成功！正在進入學生專區……", processedAt: now });
      } else {
        const attempts = Number(secret.attempts || 0) + 1;
        const locked = attempts >= CONFIG.MAX_CODE_ATTEMPTS;
        patchDoc_(secretPath, { attempts: attempts, status: locked ? "locked" : "pending", updatedAt: new Date() });
        patchDoc_(submissionPath, {
          code: "",
          status: locked ? "locked" : "invalid",
          resultMessage: locked ? "驗證錯誤次數已達上限，請重新寄送驗證碼" : "驗證碼不正確，請再確認一次",
          processedAt: new Date()
        });
      }
    } catch (error) {
      Logger.log("處理驗證提交失敗：" + error.message);
    }
  });
}

function getAndRefreshRegistrationQuota_() {
  let quota = fsGet_(CONFIG.QUOTA_PATH);
  if (!quota) throw new Error("找不到註冊名額文件：" + CONFIG.QUOTA_PATH);

  const maximum = Number(quota.maxRegistrations);
  let remaining = Number(quota.remainingRegistrations);
  const resetAt = asDate_(quota.resetAt);
  if (!Number.isInteger(maximum) || maximum < 1 || !Number.isInteger(remaining) || remaining < 0) {
    throw new Error("註冊名額文件欄位格式不正確。");
  }

  if (!resetAt || resetAt.getTime() <= Date.now()) {
    const now = new Date();
    const nextReset = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    remaining = maximum;
    patchDoc_(CONFIG.QUOTA_PATH, {
      remainingRegistrations: remaining,
      resetAt: nextReset,
      updatedAt: now
    });
    quota.remainingRegistrations = remaining;
    quota.resetAt = nextReset;
    quota.updatedAt = now;
    Logger.log("註冊名額已重設，下次重設時間：" + nextReset.toISOString());
  }
  return quota;
}

function handleJobError_(job, error) {
  const jobPath = CONFIG.QUEUE_COLLECTION + "/" + job.__id;
  const attempts = Number(job.attempts || 0) + 1;
  const mailQuota = safeRemainingQuota_();
  let status = "pending";
  if (mailQuota < 1) status = "waiting_mail_quota";
  else if (attempts >= 5) status = "failed";
  patchDoc_(jobPath, {
    status: status,
    attempts: attempts,
    lastError: String(error && error.message ? error.message : error).slice(0, 500),
    updatedAt: new Date()
  });
  if (job.type === "registration_verification" && job.uid) {
    const secretPath = CONFIG.SECRET_COLLECTION + "/" + job.uid;
    const secret = fsGet_(secretPath);
    if (secret && secret.status !== "verified") {
      patchDoc_(secretPath, { status: "send_failed", updatedAt: new Date() });
    }
  }
  Logger.log("郵件任務處理失敗 " + job.__id + "：" + error.message);
}

function isJobReady_(job) {
  const readyStatuses = ["pending", "waiting_mail_quota", "waiting_registration_quota", "waiting_cooldown"];
  if (readyStatuses.indexOf(job.status) >= 0) {
    if (job.status === "waiting_cooldown") {
      const retryAt = asDate_(job.retryAfter);
      return !retryAt || retryAt.getTime() <= Date.now();
    }
    return true;
  }
  if (job.status === "processing") {
    const processingAt = asDate_(job.processingAt);
    return !processingAt || (Date.now() - processingAt.getTime()) > CONFIG.PROCESSING_LEASE_MINUTES * 60000;
  }
  return false;
}

function markProcessing_(job) {
  patchDoc_(CONFIG.QUEUE_COLLECTION + "/" + job.__id, {
    status: "processing",
    processingAt: new Date(),
    attempts: Number(job.attempts || 0) + 1,
    updatedAt: new Date()
  });
}

function priorityForType_(type) {
  if (type === "registration_verification") return 0;
  if (type === "registration_verification_resend") return 1;
  return 2;
}

function buildVerificationEmailText_(code) {
  return [
    "您好：",
    "",
    "感謝註冊 Uschool 校園知識交流平台。",
    "您的電子郵件驗證碼為：",
    "",
    code,
    "",
    "此驗證碼 10 分鐘內有效，最多可輸入錯誤 5 次。請勿將驗證碼提供給他人。",
    "",
    "若您沒有在收件匣找到這封郵件，請檢查垃圾郵件匣或其他分類。若被誤判，請選擇「不是垃圾郵件」。也建議將 uschool.qa.platform.notice@gmail.com 加入聯絡人。",
    "",
    "這是系統自動寄送的郵件，請勿直接回覆。",
    "",
    "Uschool 校園知識交流平台"
  ].join("\n");
}

function buildVerificationEmailHtml_(code) {
  return '<div style="font-family:Arial,sans-serif;line-height:1.7;color:#222">' +
    '<h2>Uschool 校園知識交流平台</h2>' +
    '<p>您好，感謝註冊平台。請輸入以下驗證碼完成電子郵件驗證：</p>' +
    '<p style="font-size:30px;font-weight:bold;letter-spacing:6px;padding:12px 18px;background:#f3f4f6;display:inline-block">' + code + '</p>' +
    '<p>驗證碼有效期限為 10 分鐘，最多可輸入錯誤 5 次。請勿將驗證碼提供給他人。</p>' +
    '<p>若收件匣沒有這封郵件，請檢查垃圾郵件匣或其他分類。若被誤判，請選擇「不是垃圾郵件」。也建議將 <b>uschool.qa.platform.notice@gmail.com</b> 加入聯絡人。</p>' +
    '<p style="color:#666;font-size:12px">此為系統自動寄送郵件，請勿直接回覆。</p>' +
    '</div>';
}

function generateVerificationCode_() {
  const raw = Utilities.getUuid().replace(/-/g, "").slice(0, 8);
  const number = parseInt(raw, 16) % 100000000;
  return String(number).padStart(8, "0");
}

function ensureCodePepper_() {
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty("EMAIL_CODE_PEPPER")) {
    properties.setProperty("EMAIL_CODE_PEPPER", Utilities.getUuid() + Utilities.getUuid());
  }
}

function hashCode_(uid, code) {
  const pepper = PropertiesService.getScriptProperties().getProperty("EMAIL_CODE_PEPPER");
  if (!pepper) throw new Error("缺少驗證碼雜湊設定，請先執行 processEmailQueue。");
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    uid + ":" + code + ":" + pepper,
    Utilities.Charset.UTF_8
  );
  return digest.map(function (byte) {
    const value = (byte < 0 ? byte + 256 : byte).toString(16);
    return value.length === 1 ? "0" + value : value;
  }).join("");
}

function normalizeEmail_(value) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail_(value) {
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(String(value || ""));
}

function maskEmail_(email) {
  const parts = String(email).split("@");
  if (parts.length !== 2) return "***";
  return parts[0].slice(0, 2) + "***@" + parts[1];
}

function safeRemainingQuota_() {
  try { return MailApp.getRemainingDailyQuota(); } catch (error) { return 0; }
}

function toMillis_(value) {
  const date = asDate_(value);
  return date ? date.getTime() : 0;
}

function asDate_(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function assertConfiguration_() {
  if (!CONFIG.FIREBASE_PROJECT_ID || CONFIG.FIREBASE_PROJECT_ID.indexOf("REPLACE_WITH_") === 0) {
    throw new Error("請先在 Code.gs 的 CONFIG.FIREBASE_PROJECT_ID 填入 Firebase 專案 ID。");
  }
}

// ---------- Firestore REST helpers ----------

function firestoreBaseUrl_() {
  return "https://firestore.googleapis.com/v1/projects/" + encodeURIComponent(CONFIG.FIREBASE_PROJECT_ID) + "/databases/(default)/documents";
}

function firestorePathUrl_(documentPath) {
  const safePath = String(documentPath).split("/").map(encodeURIComponent).join("/");
  return firestoreBaseUrl_() + "/" + safePath;
}

function fsRequest_(method, url, payload) {
  const options = {
    method: method.toLowerCase(),
    contentType: "application/json",
    headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  };
  if (payload !== undefined && payload !== null) options.payload = JSON.stringify(payload);

  const response = UrlFetchApp.fetch(url, options);
  const status = response.getResponseCode();
  const text = response.getContentText();
  if (status === 404) return null;
  if (status < 200 || status >= 300) {
    throw new Error("Firestore REST API " + status + ": " + text.slice(0, 1000));
  }
  return text ? JSON.parse(text) : {};
}

function fsGet_(documentPath) {
  const result = fsRequest_("get", firestorePathUrl_(documentPath), null);
  return result ? decodeDocument_(result) : null;
}

function fsSet_(documentPath, data) {
  const payload = { fields: encodeMap_(data) };
  return fsRequest_("patch", firestorePathUrl_(documentPath), payload);
}

function patchDoc_(documentPath, data) {
  const fields = Object.keys(data);
  const query = fields.map(function (field) {
    return "updateMask.fieldPaths=" + encodeURIComponent(field);
  }).join("&");
  const url = firestorePathUrl_(documentPath) + (query ? "?" + query : "");
  return fsRequest_("patch", url, { fields: encodeMap_(data) });
}

function listCollection_(collectionName) {
  const results = [];
  let pageToken = "";
  let pages = 0;
  do {
    let url = firestoreBaseUrl_() + "/" + encodeURIComponent(collectionName) + "?pageSize=100";
    if (pageToken) url += "&pageToken=" + encodeURIComponent(pageToken);
    const response = fsRequest_("get", url, null);
    if (!response) break;
    (response.documents || []).forEach(function (document) {
      results.push(decodeDocument_(document));
    });
    pageToken = response.nextPageToken || "";
    pages += 1;
  } while (pageToken && pages < 20);
  return results;
}

function decodeDocument_(document) {
  const fields = decodeMap_(document.fields || {});
  const nameParts = String(document.name || "").split("/");
  fields.__id = nameParts[nameParts.length - 1];
  fields.__updateTime = document.updateTime || "";
  return fields;
}

function encodeMap_(object) {
  const result = {};
  Object.keys(object || {}).forEach(function (key) {
    result[key] = encodeValue_(object[key]);
  });
  return result;
}

function encodeValue_(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeValue_) } };
  }
  if (typeof value === "object") return { mapValue: { fields: encodeMap_(value) } };
  throw new Error("不支援的 Firestore 欄位型別：" + typeof value);
}

function decodeMap_(fields) {
  const result = {};
  Object.keys(fields || {}).forEach(function (key) {
    result[key] = decodeValue_(fields[key]);
  });
  return result;
}

function decodeValue_(value) {
  if (Object.prototype.hasOwnProperty.call(value, "stringValue")) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, "integerValue")) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, "doubleValue")) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, "booleanValue")) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, "timestampValue")) return new Date(value.timestampValue);
  if (Object.prototype.hasOwnProperty.call(value, "nullValue")) return null;
  if (value.mapValue) return decodeMap_(value.mapValue.fields || {});
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeValue_);
  return null;
}


____________________________________________________

appscripts.json
{
  "timeZone": "Asia/Taipei",
  "dependencies": {},
  "exceptionLogging": "STACKDRIVER",
  "runtimeVersion": "V8",
  "oauthScopes": [
    "https://www.googleapis.com/auth/script.external_request",
    "https://www.googleapis.com/auth/script.send_mail",
    "https://www.googleapis.com/auth/script.scriptapp",
    "https://www.googleapis.com/auth/datastore"
  ]
}

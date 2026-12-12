
import { auth, db } from "../login/firebase.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

import {
    collection,
    query,
    where,
    orderBy,
    onSnapshot,
    addDoc,
    serverTimestamp,
    doc,
    getDoc,
    updateDoc,
    getDocs,
    writeBatch,
    deleteDoc
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";


// ===== HTML 元素 =====

const questionForm = document.getElementById("questionForm");
const progressContainer = document.getElementById("progressQuestions");
const historyContainer = document.getElementById("historyQuestions");

const historyPrev = document.getElementById("historyPrev");
const historyNext = document.getElementById("historyNext");
const historyPageInfo = document.getElementById("historyPageInfo");

const formNotice = document.getElementById("formNotice");


// ===== 資料狀態 =====

let allQuestions = [];
let unsubscribeQuestions = null;

let historyPage = 1;
const HISTORY_PAGE_SIZE = 5;


// ===== 日期處理 =====

function getTimestampValue(value) {
    if (!value) return 0;

    if (typeof value.toMillis === "function") {
        return value.toMillis();
    }

    if (value instanceof Date) {
        return value.getTime();
    }

    return 0;
}


function formatDate(value) {
    if (!value) return "尚未記錄";

    let date;

    if (typeof value.toDate === "function") {
        date = value.toDate();
    } else if (value instanceof Date) {
        date = value;
    } else {
        return "尚未記錄";
    }

    return date.toLocaleString("zh-TW", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    });
}


// ===== 狀態文字 =====

const statusInformation = {
    waiting: {
        label: "等待中",
        className: "waiting"
    },
    answered: {
        label: "已回答",
        className: "answered"
    },
    completed: {
        label: "完成",
        className: "completed"
    },
    withdrawn: {
        label: "未提問",
        className: "withdrawn"
    }
};


// ===== 建立提問卡片 =====

function createQuestionCard(question, sectionType) {

    const card = document.createElement("article");
    card.className = "mq-card";

    const header = document.createElement("div");
    header.className = "mq-card-header";

    const title = document.createElement("h3");
    title.className = "mq-card-title";
    title.textContent = question.title || "未命名提問";

    const status = document.createElement("span");

    const statusInfo =
        statusInformation[question.progressStatus] ||
        statusInformation.waiting;

    status.className = `mq-status mq-status-${statusInfo.className}`;
    status.textContent = statusInfo.label;

    header.append(title, status);


    const meta = document.createElement("p");
    meta.className = "mq-meta";

    meta.textContent =
        `${question.subject || "未分類"} ｜ ` +
        `提問時間：${formatDate(question.createdAt)} ｜ ` +
        `最近更新：${formatDate(question.updatedAt)}`;


    const content = document.createElement("p");
    content.className = "mq-content";
    content.textContent = question.content || "沒有問題說明。";


    const replyButton = document.createElement("button");
    replyButton.type = "button";
    replyButton.className = "mq-text-button";
    replyButton.dataset.action = "replies";
    replyButton.dataset.id = question.id;
    replyButton.textContent = "查看教師回覆";


    const replyPanel = document.createElement("div");
    replyPanel.className = "mq-replies";
    replyPanel.hidden = true;


    const actions = document.createElement("div");
    actions.className = "mq-actions";


    // 提問進度區：等待中可以收回，已回答可以標記完成。
    if (sectionType === "progress") {

        if (question.progressStatus === "waiting") {

            actions.appendChild(
                createActionButton("收回", "withdraw", question.id)
            );

        } else if (question.progressStatus === "answered") {

            actions.appendChild(
                createActionButton("搞定", "complete", question.id)
            );

        }

    }


    // 歷史區：收回的提問可以重新提問。
    if (sectionType === "history") {

        if (question.progressStatus === "withdrawn") {

            actions.appendChild(
                createActionButton("重新提問", "reask", question.id)
            );

        }

        actions.appendChild(
            createActionButton("刪除記錄", "delete", question.id)
        );

    }


    card.append(
        header,
        meta,
        content,
        replyButton,
        replyPanel,
        actions
    );

    return card;
}


function createActionButton(label, action, questionId) {

    const button = document.createElement("button");

    button.type = "button";
    button.className = "mq-action-button";
    button.textContent = label;

    button.dataset.action = action;
    button.dataset.id = questionId;

    return button;
}


// ===== 顯示提問清單 =====

function renderQuestionList(container, questions, sectionType) {

    container.replaceChildren();

    if (questions.length === 0) {

        const empty = document.createElement("p");
        empty.className = "mq-empty";

        empty.textContent = sectionType === "progress"
            ? "目前沒有進行中的提問。"
            : "目前沒有歷史提問紀錄。";

        container.appendChild(empty);
        return;
    }

    questions.forEach(question => {

        container.appendChild(
            createQuestionCard(question, sectionType)
        );

    });
}


// ===== 進度區與歷史區更新 =====

function renderAllQuestions() {

    // 最新更新的提問排在最上面。
    const sortedQuestions = [...allQuestions].sort((a, b) => {

        const timeA = getTimestampValue(a.updatedAt || a.createdAt);
        const timeB = getTimestampValue(b.updatedAt || b.createdAt);

        return timeB - timeA;

    });


    const progressQuestions = sortedQuestions.filter(question =>
        ["waiting", "answered"].includes(question.progressStatus)
    );

    const historyQuestions = sortedQuestions.filter(question =>
        ["completed", "withdrawn"].includes(question.progressStatus)
    );


    renderQuestionList(
        progressContainer,
        progressQuestions,
        "progress"
    );


    renderHistory(historyQuestions);

}


function renderHistory(historyQuestions) {

    historyContainer.replaceChildren();

    const totalPages = Math.max(
        1,
        Math.ceil(historyQuestions.length / HISTORY_PAGE_SIZE)
    );

    if (historyPage > totalPages) {
        historyPage = totalPages;
    }

    const startIndex = (historyPage - 1) * HISTORY_PAGE_SIZE;

    const pageQuestions = historyQuestions.slice(
        startIndex,
        startIndex + HISTORY_PAGE_SIZE
    );


    if (pageQuestions.length === 0) {

        const empty = document.createElement("p");
        empty.className = "mq-empty";
        empty.textContent = "目前沒有歷史提問紀錄。";

        historyContainer.appendChild(empty);

    } else {

        pageQuestions.forEach(question => {

            historyContainer.appendChild(
                createQuestionCard(question, "history")
            );

        });

    }


    historyPageInfo.textContent =
        `第 ${historyPage} / ${totalPages} 頁`;

    historyPrev.disabled = historyPage <= 1;
    historyNext.disabled = historyPage >= totalPages;

}


// ===== 歷史記錄分頁 =====

historyPrev.addEventListener("click", () => {

    if (historyPage > 1) {
        historyPage--;
        renderAllQuestions();
    }

});


historyNext.addEventListener("click", () => {

    historyPage++;
    renderAllQuestions();

});


// ===== 讀取教師回覆 =====

async function loadReplies(questionId, panel, button) {

    panel.hidden = false;

    if (panel.dataset.loaded === "true") {
        return;
    }

    panel.textContent = "正在載入回覆……";
    button.disabled = true;

    try {

        const repliesQuery = query(
            collection(db, "questions", questionId, "replies"),
            orderBy("createdAt", "asc")
        );

        const snapshot = await getDocs(repliesQuery);

        panel.replaceChildren();

        if (snapshot.empty) {

            panel.textContent = "目前尚無教師回覆。";

        } else {

            snapshot.forEach(replyDoc => {

                const reply = replyDoc.data();

                const item = document.createElement("div");
                item.className = "mq-reply-item";

                const teacher = document.createElement("strong");
                teacher.textContent =
                    reply.teacherName || reply.authorName || "教師";

                const time = document.createElement("small");
                time.textContent = formatDate(reply.createdAt);

                const message = document.createElement("p");
                message.textContent =
                    reply.content || reply.message || "此回覆沒有文字內容。";

                item.append(teacher, time, message);
                panel.appendChild(item);

            });

        }

        panel.dataset.loaded = "true";

    } catch (error) {

        console.error("讀取教師回覆失敗：", error);
        panel.textContent = "目前無法載入回覆，請稍後再試。";

    } finally {

        button.disabled = false;

    }

}


// // ===== 刪除提問及其回覆 =====

// async function deleteQuestionAndReplies(questionId) {

//     const repliesReference = collection(
//         db,
//         "questions",
//         questionId,
//         "replies"
//     );

//     const repliesSnapshot = await getDocs(repliesReference);

//     // Firestore 一個 batch 最多 500 個寫入操作。
//     // 這裡每批最多刪除 450 則回覆。
//     const replyDocuments = repliesSnapshot.docs;

//     for (let i = 0; i < replyDocuments.length; i += 450) {

//         const batch = writeBatch(db);

//         replyDocuments
//             .slice(i, i + 450)
//             .forEach(replyDocument => {
//                 batch.delete(replyDocument.ref);
//             });

//         await batch.commit();

//     }

//     // 回覆刪除完成後，才刪除提問本身。
//     await deleteDoc(doc(db, "questions", questionId));

// }

// async function deleteQuestionAndReplies(questionId) {
//     const repliesReference = collection(
//         db,
//         "questions",
//         questionId,
//         "replies"
//     );

//     const endorsementsReference = collection(
//         db,
//         "questions",
//         questionId,
//         "endorsements"
//     );

//     // 同時讀取回覆與附議紀錄。
//     const [repliesSnapshot, endorsementsSnapshot] = await Promise.all([
//         getDocs(repliesReference),
//         getDocs(endorsementsReference)
//     ]);

//     const childReferences = [
//         ...repliesSnapshot.docs.map(item => item.ref),
//         ...endorsementsSnapshot.docs.map(item => item.ref)
//     ];

//     // Firestore 每個 batch 最多 500 個寫入；每批保留餘裕。
//     for (let i = 0; i < childReferences.length; i += 450) {
//         const batch = writeBatch(db);

//         childReferences
//             .slice(i, i + 450)
//             .forEach(reference => batch.delete(reference));

//         await batch.commit();
//     }

//     // 回覆與附議紀錄刪除完成後，再刪除提問本身。
//     await deleteDoc(doc(db, "questions", questionId));
// }

async function deleteQuestionAndReplies(questionId) {
    const questionPath = ["questions", questionId];

    const childCollections = [
        "replies",
        "endorsements",
        "comments",
        "commentKeys"
    ];

    const snapshots = await Promise.all(
        childCollections.map(name =>
            getDocs(collection(db, ...questionPath, name))
        )
    );

    const childReferences = snapshots.flatMap(snapshot =>
        snapshot.docs.map(item => item.ref)
    );

    // Firestore 每個 batch 最多 500 個寫入；每批最多 450 筆，保留餘裕。
    for (let i = 0; i < childReferences.length; i += 450) {
        const batch = writeBatch(db);

        childReferences
            .slice(i, i + 450)
            .forEach(reference => batch.delete(reference));

        await batch.commit();
    }

    // 子集合清理完成後，再刪除提問主文件。
    await deleteDoc(doc(db, "questions", questionId));
}


// ===== 按鈕事件 =====

async function handleQuestionAction(event) {

    const button = event.target.closest("button[data-action]");

    if (!button || !event.currentTarget.contains(button)) {
        return;
    }

    const action = button.dataset.action;
    const questionId = button.dataset.id;

    const question = allQuestions.find(item => item.id === questionId);

    if (!question) return;


    // 查看回覆。
    if (action === "replies") {

        const card = button.closest(".mq-card");
        const panel = card.querySelector(".mq-replies");

        if (!panel.hidden) {
            panel.hidden = true;
            return;
        }

        await loadReplies(questionId, panel, button);
        return;

    }


    let nextStatus = null;
    let confirmMessage = "";


    if (action === "withdraw") {

        nextStatus = "withdrawn";
        confirmMessage = "確定要收回這個提問嗎？";

    } else if (action === "complete") {

        nextStatus = "completed";
        confirmMessage = "確定已經解決問題，並將它移入歷史記錄嗎？";

    } else if (action === "reask") {

        nextStatus = "waiting";
        confirmMessage =
            "確定要重新提問嗎？這筆提問會重新出現在進度區最上方。";

    }


    if (action === "delete") {

        const confirmed = confirm(
            "確定刪除此筆歷史記錄嗎？其下的教師回覆也會一起刪除，且無法復原。"
        );

        if (!confirmed) return;

        button.disabled = true;

        try {

            await deleteQuestionAndReplies(questionId);
            alert("歷史記錄已刪除。");

        } catch (error) {

            console.error("刪除歷史記錄失敗：", error);
            alert("刪除失敗，請確認網路或 Firestore 權限設定。");

        } finally {

            button.disabled = false;

        }

        return;

    }


    if (!nextStatus || !confirm(confirmMessage)) {
        return;
    }

    button.disabled = true;

    try {

        await updateDoc(
            doc(db, "questions", questionId),
            {
                progressStatus: nextStatus,
                updatedAt: serverTimestamp()
            }
        );


        if (action === "reask") {

            alert(
                "已重新提問，資料已回到進度區。\n" +
                "目前教師通知功能尚未串接，因此這次不會自動寄送通知。"
            );

        }

    } catch (error) {

        console.error("更新提問狀態失敗：", error);

        alert(
            "更新失敗，請確認 Firestore 安全規則是否已發布。"
        );

    } finally {

        button.disabled = false;

    }

}


progressContainer.addEventListener("click", handleQuestionAction);
historyContainer.addEventListener("click", handleQuestionAction);


// ===== 登入狀態與 Firestore 即時監聽 =====

onAuthStateChanged(auth, async user => {

    if (unsubscribeQuestions) {
        unsubscribeQuestions();
        unsubscribeQuestions = null;
    }

    allQuestions = [];
    historyPage = 1;

    if (!user) {

        progressContainer.textContent = "請先登入學生帳號。";
        historyContainer.textContent = "登入後即可查看歷史提問。";

        return;

    }


    try {

        const userSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (
            !userSnapshot.exists() ||
            userSnapshot.data().role !== "student" ||
            userSnapshot.data().status !== "active"
        ) {

            progressContainer.textContent = "此帳號沒有學生專區的存取權限。";
            historyContainer.textContent = "";

            return;

        }


        const questionsQuery = query(
            collection(db, "questions"),
            where("authorId", "==", user.uid),
            orderBy("updatedAt", "desc")
        );


        unsubscribeQuestions = onSnapshot(
            questionsQuery,

            snapshot => {

                allQuestions = snapshot.docs.map(document => ({
                    id: document.id,
                    ...document.data()
                }));

                renderAllQuestions();

            },

            error => {

                console.error("讀取我的提問失敗：", error);

                progressContainer.textContent =
                    "讀取提問失敗，請確認 Firestore 索引與安全規則。";

                historyContainer.textContent = "";

            }
        );


    } catch (error) {

        console.error("驗證學生帳號失敗：", error);

        progressContainer.textContent =
            "無法確認學生帳號資料，請重新登入。";

    }

});


// ===== Firestore 提交提問 =====

questionForm.addEventListener("submit", async event => {

    event.preventDefault();

    if (!questionForm.reportValidity()) {
        return;
    }


    const user = auth.currentUser;

    if (!user) {

        alert("登入狀態已失效，請重新登入。");
        return;

    }


    // 附件目前還沒有接上 Firebase Storage。
    // 為避免使用者誤以為檔案已經上傳，暫時阻止含附件的提交。
    const attachmentCount =
        window.getSelectedAttachmentCount?.() || 0;

    if (attachmentCount > 0) {

        alert(
            "目前附件雲端上傳功能尚未完成。\n" +
            "請先移除附件，再提交提問。"
        );

        return;

    }


    const submitButton = questionForm.querySelector(".submit-button");
    console.log("submitButton", submitButton);
    const originalButtonText = submitButton.textContent;

    submitButton.disabled = true;
    submitButton.textContent = "正在提交……";


    try {

        const userSnapshot = await getDoc(
            doc(db, "users", user.uid)
        );

        if (
            !userSnapshot.exists() ||
            userSnapshot.data().role !== "student" ||
            userSnapshot.data().status !== "active"
        ) {

            throw new Error("目前帳號不是有效的學生帳號。");

        }


        const studentName =
            userSnapshot.data().name || "學生";

        const visibility =
            document.getElementById("publicConsent").checked
                ? "public"
                : "hidden";
        console.log("visibility", visibility);
        const isAnonymous = 
            document.getElementById("anonymousConsent").checked
                ? true
                : false ;
        console.log("isAnonymous", isAnonymous);
        const questionData = {

            title: document.getElementById("questionTitle").value.trim(),

            content: document.getElementById("questionContent").value.trim(),

            subject: document.getElementById("subject").value,

            authorId: user.uid,

            authorName: studentName,

            status: visibility,

            isAnonymous: isAnonymous,

            progressStatus: "waiting",

            deadline:
                document.getElementById("deadline").value || "",

            preferredSlots:
                window.getSelectedTimeSlots?.() || [],

            meetingMode:
                document.getElementById("meetingMode").value,

            preferredTeacher:
                document.getElementById("preferredTeacher").value || "",

            // attachments: [],

            // createdAt: serverTimestamp(),

            attachments: [],
            comments: [],
            endorsementCount: 0,
            createdAt: serverTimestamp(),

            updatedAt: serverTimestamp()

        };


        await addDoc(
            collection(db, "questions"),
            questionData
        );


        questionForm.reset();

        if (formNotice) {

            formNotice.textContent =
                "提問已成功保存至 Firestore。附件上傳與教師通知功能尚未開放。";

        }

        alert("提問已成功提交！");


    } catch (error) {

        console.error("提交提問失敗：", error);

        alert(
            "提問提交失敗。\n" +
            "請確認 Firestore 安全規則、Firebase 連線及學生帳號資料。"
        );

    } finally {

        submitButton.disabled = false;
        submitButton.textContent = originalButtonText;

    }

});



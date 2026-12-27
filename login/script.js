// import {
//     createUserWithEmailAndPassword,
//     signInWithEmailAndPassword,
//     signOut
// } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    deleteUser
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

// import {
//     doc,
//     setDoc,
//     getDoc
// } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

// import {
//     doc,
//     setDoc,
//     getDoc,
//     onSnapshot
// } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

import {
    doc,
    setDoc,
    getDoc,
    onSnapshot,
    collection,
    addDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

import { auth, db } from "./firebase.js";

const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");

const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

const message = document.getElementById("message");

// ===== Email 註冊驗證 =====
const emailVerificationPanel = document.getElementById("emailVerificationPanel");
const verificationEmailLabel = document.getElementById("verificationEmailLabel");
const verificationStatus = document.getElementById("verificationStatus");
const emailVerificationForm = document.getElementById("emailVerificationForm");
const verificationCodeInput = document.getElementById("verificationCode");
const resendVerificationBtn = document.getElementById("resendVerificationBtn");
const backToLoginFromVerificationBtn = document.getElementById("backToLoginFromVerificationBtn");
const changeVerificationEmailBtn = document.getElementById("changeVerificationEmailBtn");
const verificationQueueProgress = document.getElementById("verificationQueueProgress");
const verificationProgressTrack = document.getElementById("verificationProgressTrack");
const verificationWaitHint = document.getElementById("verificationWaitHint");
const verificationElapsed = document.getElementById("verificationElapsed");
const verificationSupportCode = document.getElementById("verificationSupportCode");
// const notificationStatus = document.getElementById("registrationNotificationStatus");

let verificationAccountType = "student";
let queueWaitStartedAt = 0;
let queueWaitTimer = null;
let currentAccountData = {};

let stopVerificationUserListener = null;
let stopVerificationQueueListener = null;
let verificationRedirecting = false;
let verificationUid = null;
let verificationEmail = null;
let verificationQueueId = null;

// function showEmailVerificationPanel(uid, email) {
//     verificationUid = uid;
//     verificationEmail = String(email || "").trim().toLowerCase();
//     verificationQueueId = `registration_${uid}`;
//     verificationRedirecting = false;

//     loginForm.classList.add("hidden");
//     registerForm.classList.add("hidden");
//     emailVerificationPanel.classList.remove("hidden");
//     document.body.classList.add("email-verification-active");
//     verificationEmailLabel.textContent = `驗證信將寄送至：${verificationEmail}`;
//     verificationStatus.textContent = "註冊資料已建立，正在等待平台寄送驗證碼。請稍候，並留意垃圾郵件匣。";
//     verificationCodeInput.value = "";
//     resendVerificationBtn.disabled = true;

//     if (stopVerificationUserListener) stopVerificationUserListener();
//     if (stopVerificationQueueListener) stopVerificationQueueListener();

//     const userRef = doc(db, "users", uid);
//     stopVerificationUserListener = onSnapshot(userRef, (snapshot) => {
//         if (!snapshot.exists()) return;
//         const data = snapshot.data();

//         if (data.status === "active" && data.emailVerified === true && !verificationRedirecting) {
//             verificationRedirecting = true;
//             verificationStatus.textContent = "電子郵件驗證成功！正在進入學生專區……";
//             window.location.href = "../student/index.html";
//         }
//     }, (error) => {
//         console.error("監聽驗證帳號狀態失敗：", error);
//         verificationStatus.textContent = "目前無法確認驗證狀態，請重新整理後登入查看。";
//     });

//     const queueRef = doc(db, "emailNotificationQueue", verificationQueueId);
//     stopVerificationQueueListener = onSnapshot(queueRef, (snapshot) => {
//         if (!snapshot.exists()) {
//             verificationStatus.textContent = "帳號資料已建立，但郵件任務尚未出現在佇列中。請稍後重新登入或聯絡管理員。";
//             return;
//         }

//         const status = snapshot.data().status;
//         if (status === "sent") {
//             resendVerificationBtn.disabled = false;
//             verificationStatus.textContent = "驗證信已寄出！請檢查收件匣、垃圾郵件匣及其他分類。驗證碼 10 分鐘內有效。";
//         } else if (status === "waiting_mail_quota") {
//             resendVerificationBtn.disabled = true;
//             verificationStatus.textContent = "目前郵件寄送額度暫時不足，已保留你的驗證任務，額度恢復後會自動寄送。";
//         } else if (status === "waiting_registration_quota") {
//             resendVerificationBtn.disabled = true;
//             verificationStatus.textContent = "本期註冊驗證名額已用完，你的任務正在等候下一個名額週期。";
//         } else if (status === "processing" || status === "pending") {
//             resendVerificationBtn.disabled = true;
//             verificationStatus.textContent = "驗證信正在排隊處理，請稍候。";
//         } else if (status === "failed") {
//             resendVerificationBtn.disabled = true;
//             verificationStatus.textContent = "驗證郵件暫時無法寄送，請稍後使用重新寄送功能。";
//         }

//         message.textContent = "";
//         message.hidden = true;
//     }, (error) => {
//         console.error("監聽郵件任務失敗：", error);
//         verificationStatus.textContent = "目前無法取得郵件狀態，請稍後重新整理。";
//     });
// }
function stopQueueWaitClock(keepDetails = false) {
    if (queueWaitTimer) window.clearInterval(queueWaitTimer);
    queueWaitTimer = null;
    verificationProgressTrack.hidden = true;
    if (!keepDetails) verificationQueueProgress.hidden = true;
}

function startQueueWaitClock() {
    stopQueueWaitClock();
    queueWaitStartedAt = Date.now();
    verificationQueueProgress.hidden = false;
    verificationProgressTrack.hidden = false;

    const update = () => {
        const seconds = Math.floor((Date.now() - queueWaitStartedAt) / 1000);
        verificationElapsed.textContent = `已等待 ${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
        verificationWaitHint.textContent = seconds >= 180
            ? "已等待超過 3 分鐘。Apps Script 會由定時觸發器定期檢查佇列，Google 不保證每分鐘準時執行；任務仍保存在系統中，請勿重複註冊。若超過 5 分鐘仍無更新，請提供下方支援編號給管理員。"
            : "通常約 1–3 分鐘。Apps Script 每分鐘檢查郵件佇列，但觸發時間可能浮動；離開頁面不會取消任務。";
    };
    update();
    queueWaitTimer = window.setInterval(update, 1000);
}

function watchVerificationQueue(jobId) {
    if (stopVerificationQueueListener) stopVerificationQueueListener();
    verificationQueueId = jobId;
    startQueueWaitClock();

    const queueRef = doc(db, "emailNotificationQueue", jobId);
    stopVerificationQueueListener = onSnapshot(queueRef, (snapshot) => {
        if (!snapshot.exists()) {
            verificationStatus.textContent = "驗證任務尚未出現在佇列中。請稍後重新整理或重新登入查看。";
            verificationSupportCode.textContent = `任務編號：${jobId.slice(-8).toUpperCase()}`;
            return;
        }

        const job = snapshot.data();
        verificationSupportCode.textContent = job.supportCode
            ? `支援編號：${job.supportCode}`
            : `任務編號：${jobId.slice(-8).toUpperCase()}`;

        if (["pending", "processing", "waiting_cooldown"].includes(job.status)) {
            verificationQueueProgress.hidden = false;
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = job.userMessage || "驗證郵件已進入佇列，正在等待處理。";
        } else if (job.status === "waiting_mail_quota") {
            verificationQueueProgress.hidden = false;
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = job.userMessage || "寄件額度暫時不足，任務已保留，系統會持續檢查額度恢復狀態。";
            verificationWaitHint.textContent = "Google 郵件配額有自己的 24 小時週期；恢復時間可能浮動，系統會以實際剩餘額度為準。";
        } else if (job.status === "waiting_priority_quota") {
            verificationQueueProgress.hidden = false;
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = job.userMessage || "本期共用驗證優先名額已用完，任務仍保留在佇列中。";
            verificationWaitHint.textContent = "學生註冊、教師申請、重寄、修改信箱及附加信箱驗證共用 20 次優先名額。";
        } else if (job.status === "sent") {
            stopQueueWaitClock();
            verificationStatus.textContent = job.userMessage || "驗證信已寄出，請檢查收件匣、垃圾郵件匣及其他分類。";
            resendVerificationBtn.disabled = currentAccountData.resendUsed === true || !currentAccountData.verificationSentAt;
        } else if (job.status === "verification_completed") {
            stopQueueWaitClock();
            verificationStatus.textContent = verificationAccountType === "teacher"
                ? "電子郵件已驗證，教師申請等待管理員審核。"
                : "電子郵件驗證成功，正在進入學生專區……";
        } else if (job.status === "failed") {
            stopQueueWaitClock(true);
            resendVerificationBtn.disabled = currentAccountData.resendUsed === true || !currentAccountData.verificationSentAt;
            verificationStatus.textContent = (job.userMessage || "郵件任務處理失敗。") +
                (job.supportCode ? ` 支援編號：${job.supportCode}` : "");
        }
    }, (error) => {
        console.error("監聽郵件任務失敗：", error);
        verificationStatus.textContent = "目前無法取得郵件狀態，請稍後重新整理或重新登入。";
    });
}

function showEmailVerificationPanel(uid, email, accountType = "student") {
    verificationUid = uid;
    verificationAccountType = accountType;
    verificationEmail = String(email || "").trim().toLowerCase();
    verificationQueueId = accountType === "teacher" ? `teacher_registration_${uid}` : `registration_${uid}`;
    verificationRedirecting = false;

    loginForm.classList.add("hidden");
    registerForm.classList.add("hidden");
    emailVerificationPanel.classList.remove("hidden");
    document.body.classList.add("email-verification-active");
    message.hidden = true;
    verificationEmailLabel.textContent = `驗證信將寄送至：${verificationEmail}`;
    verificationStatus.textContent = "註冊資料已建立，正在等待平台寄送驗證碼。";
    verificationCodeInput.value = "";
    resendVerificationBtn.disabled = true;
    changeVerificationEmailBtn.disabled = true;

    if (stopVerificationUserListener) stopVerificationUserListener();
    const accountRef = accountType === "teacher"
        ? doc(db, "teacherApplications", uid)
        : doc(db, "users", uid);

    stopVerificationUserListener = onSnapshot(accountRef, (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data();
        const mailRemaining = Number(data.mailQuotaRemaining ?? 0);
        const exhausted = data.quotaStatus === "exhausted" || mailRemaining <= 0;
        notificationStatus.classList.toggle("is-exhausted", exhausted);

        if (exhausted) {
            notificationStatus.innerHTML =
                `<span class="mail-status-dot"></span> 通知系統：恢復倒數 ${formatQuotaCountdown(data.quotaResumeAt)}`;
        } else {
            notificationStatus.innerHTML =
                `<span class="mail-status-dot"></span> 通知系統：剩餘寄件額度 ${mailRemaining} 位`;
        }
        currentAccountData = data;

        if (data.email) {
            verificationEmail = String(data.email).toLowerCase();
            verificationEmailLabel.textContent = `驗證信將寄送至：${verificationEmail}`;
        }
        changeVerificationEmailBtn.disabled = data.emailChangeUsed === true || data.emailVerified === true;
        resendVerificationBtn.disabled = data.resendUsed === true || !data.verificationSentAt;

        if (accountType === "student" && data.status === "active" && data.emailVerified === true && !verificationRedirecting) {
            verificationRedirecting = true;
            stopQueueWaitClock();
            verificationStatus.textContent = "電子郵件驗證成功！正在進入學生專區……";
            window.location.href = "../student/index.html";
        }

        if (accountType === "teacher" && data.status === "pending" && data.emailVerified === true) {
            stopQueueWaitClock();
            verificationStatus.textContent = "電子郵件驗證成功！教師申請已送交管理員審核。請返回登入頁。";
            emailVerificationForm.classList.add("hidden");
            resendVerificationBtn.disabled = true;
            changeVerificationEmailBtn.disabled = true;
        }
    }, (error) => {
        console.error("監聽驗證帳號狀態失敗：", error);
        verificationStatus.textContent = "目前無法確認驗證狀態，請重新整理後登入查看。";
    });

    watchVerificationQueue(verificationQueueId);
}

function formatQuotaCountdown(value) {
    if (!value || typeof value.toDate !== "function") return "等待系統重新檢查";
    const target = value.toDate().getTime();
    const seconds = Math.max(0, Math.floor((target - Date.now()) / 1000));
    const hours = String(Math.floor(seconds / 3600)).padStart(2, "0");
    const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
    const secs = String(seconds % 60).padStart(2, "0");
    return `${hours}:${minutes}:${secs}`;
}

// // 使用者送出驗證碼：建立一筆提交紀錄，由 Apps Script 後端比對私有雜湊。
// emailVerificationForm.addEventListener("submit", async (event) => {
//     event.preventDefault();

//     const user = auth.currentUser;
//     if (!user || user.uid !== verificationUid) {
//         verificationStatus.textContent = "登入狀態已失效，請重新登入後繼續驗證。";
//         return;
//     }

//     const code = verificationCodeInput.value.trim();
//     if (!/^\d{8}$/.test(code)) {
//         verificationStatus.textContent = "請輸入完整的 8 位數驗證碼。";
//         return;
//     }

//     verificationStatus.textContent = "驗證碼已送交系統檢查……";

//     try {
//         const submissionRef = await addDoc(collection(db, "emailVerificationSubmissions"), {
//             uid: user.uid,
//             code: code,
//             queueId: verificationQueueId,
//             status: "pending",
//             submittedAt: serverTimestamp()
//         });

//         let stopSubmissionListener = function () {};
//         stopSubmissionListener = onSnapshot(submissionRef, (snapshot) => {
//             if (!snapshot.exists()) return;
//             const result = snapshot.data();
//             if (result.status === "invalid") {
//                 verificationStatus.textContent = result.resultMessage || "驗證碼不正確，請再試一次。";
//                 stopSubmissionListener();
//             } else if (result.status === "expired") {
//                 verificationStatus.textContent = result.resultMessage || "驗證碼已過期，請重新寄送。";
//                 stopSubmissionListener();
//             } else if (result.status === "locked") {
//                 verificationStatus.textContent = result.resultMessage || "驗證錯誤次數已達上限，請重新寄送。";
//                 stopSubmissionListener();
//             } else if (result.status === "not_ready") {
//                 verificationStatus.textContent = result.resultMessage || "驗證郵件尚未準備完成，請稍後再試。";
//                 stopSubmissionListener();
//             } else if (result.status === "verified") {
//                 verificationStatus.textContent = "驗證成功！正在進入學生專區……";
//                 stopSubmissionListener();
//             } else if (result.status === "failed") {
//                 verificationStatus.textContent = result.resultMessage || "驗證處理失敗，請聯絡管理員。";
//                 stopSubmissionListener();
//             }
//         }, (error) => {
//             console.error("監聽驗證提交失敗：", error);
//             verificationStatus.textContent = "無法取得驗證結果，請稍後重新登入查看。";
//             stopSubmissionListener();
//         });
//     } catch (error) {
//         console.error(error);
//         verificationStatus.textContent = "提交驗證碼失敗：" + error.message;
//     }
// });

// // 重寄不會再次扣除「首次註冊名額」，但仍會消耗 Google 郵件收件者配額。
// resendVerificationBtn.addEventListener("click", async () => {
//     const user = auth.currentUser;
//     if (!user || user.uid !== verificationUid) {
//         verificationStatus.textContent = "登入狀態已失效，請重新登入後繼續。";
//         return;
//     }

//     resendVerificationBtn.disabled = true;
//     verificationStatus.textContent = "正在將重新寄送要求加入佇列……";

//     try {
//         const jobId = `resend_${user.uid}_${Date.now()}`;
//         await setDoc(doc(db, "emailNotificationQueue", jobId), {
//             uid: user.uid,
//             type: "registration_verification_resend",
//             recipient: verificationEmail,
//             priority: 1,
//             status: "pending",
//             attempts: 0,
//             createdAt: serverTimestamp()
//         });
//         verificationStatus.textContent = "重新寄送要求已排入佇列。系統有 60 秒冷卻時間，且每個帳號最多重新寄送 3 次。";
//         window.setTimeout(() => {
//             resendVerificationBtn.disabled = false;
//         }, 65000);
//     } catch (error) {
//         console.error(error);
//         verificationStatus.textContent = "無法建立重新寄送任務：" + error.message;
//         resendVerificationBtn.disabled = false;
//     }
// });

// backToLoginFromVerificationBtn.addEventListener("click", async () => {
//     if (stopVerificationUserListener) stopVerificationUserListener();
//     if (stopVerificationQueueListener) stopVerificationQueueListener();
//     stopVerificationUserListener = null;
//     stopVerificationQueueListener = null;
//     verificationUid = null;
//     verificationEmail = null;
//     verificationQueueId = null;
//     document.body.classList.remove("email-verification-active");
//     emailVerificationPanel.classList.add("hidden");
//     await signOut(auth);
//     loginForm.classList.remove("hidden");
//     registerForm.classList.add("hidden");
//     loginTab.classList.add("active");
//     registerTab.classList.remove("active");
//     message.hidden = false;
//     message.textContent = "你可以稍後重新登入，繼續完成電子郵件驗證。";
// });
emailVerificationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) {
        verificationStatus.textContent = "登入狀態已失效，請重新登入後繼續驗證。";
        return;
    }
    const code = verificationCodeInput.value.trim();
    if (!/^\d{8}$/.test(code)) {
        verificationStatus.textContent = "請輸入完整的 8 位數驗證碼。";
        return;
    }
    verificationStatus.textContent = "驗證碼已送交系統檢查……";
    try {
        const submissionRef = await addDoc(collection(db, "emailVerificationSubmissions"), {
            uid: user.uid,
            accountType: verificationAccountType,
            code: code,
            queueId: verificationQueueId,
            status: "pending",
            submittedAt: serverTimestamp()
        });
        let stopSubmissionListener = function () {};
        stopSubmissionListener = onSnapshot(submissionRef, (snapshot) => {
            if (!snapshot.exists()) return;
            const result = snapshot.data();
            if (["invalid", "expired", "locked", "not_ready", "failed"].includes(result.status)) {
                verificationStatus.textContent = result.resultMessage || "驗證未完成，請依提示重新操作。";
                stopSubmissionListener();
            } else if (result.status === "verified") {
                verificationStatus.textContent = result.resultMessage || "驗證成功！";
                stopSubmissionListener();
            }
        }, (error) => {
            console.error("監聽驗證提交失敗：", error);
            verificationStatus.textContent = "無法取得驗證結果，請稍後重新登入查看。";
            stopSubmissionListener();
        });
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "提交驗證碼失敗，請稍後重試。";
    }
});

resendVerificationBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) {
        verificationStatus.textContent = "登入狀態已失效，請重新登入後繼續。";
        return;
    }
    if (!currentAccountData.verificationSentAt) {
        resendVerificationBtn.disabled = true;
        verificationStatus.textContent = "第一封驗證信尚未成功寄出，目前不能重寄。請先等待佇列處理。";
        return;
    }
    if (currentAccountData.resendUsed === true) {
        resendVerificationBtn.disabled = true;
        verificationStatus.textContent = "此帳號已使用過一次重新寄送機會。";
        return;
    }
    resendVerificationBtn.disabled = true;
    const jobId = `resend_${verificationAccountType}_${user.uid}_${Date.now()}`;
    const type = verificationAccountType === "teacher"
        ? "teacher_registration_verification_resend"
        : "registration_verification_resend";
    try {
        await setDoc(doc(db, "emailNotificationQueue", jobId), {
            uid: user.uid,
            type: type,
            recipient: verificationEmail,
            priority: 1,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });
        watchVerificationQueue(jobId);
        verificationStatus.textContent = "重新寄送要求已排入佇列。重寄會消耗共用的 20 次驗證優先名額。";
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "無法建立重新寄送任務，請稍後重試。";
        resendVerificationBtn.disabled = currentAccountData.resendUsed === true || !currentAccountData.verificationSentAt;
    }
});

changeVerificationEmailBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) {
        verificationStatus.textContent = "登入狀態已失效，請重新登入後繼續。";
        return;
    }
    if (currentAccountData.emailChangeUsed === true) {
        changeVerificationEmailBtn.disabled = true;
        verificationStatus.textContent = "此帳號已使用過一次修改郵件地址的機會。";
        return;
    }

    const input = prompt("請輸入新的電子郵件地址：", verificationEmail);
    if (input === null) return;
    const newEmail = input.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
        alert("電子郵件格式不正確，請重新輸入。");
        return;
    }
    if (newEmail === verificationEmail) {
        alert("新郵件地址與目前地址相同，無需修改。");
        return;
    }
    if (!confirm(`確定將驗證信寄送至新的地址：\n${newEmail}\n\n原驗證碼會在新地址郵件寄送成功後失效。此帳號只有一次修改機會。`)) return;

    changeVerificationEmailBtn.disabled = true;
    resendVerificationBtn.disabled = true;
    const jobId = `email_change_${verificationAccountType}_${user.uid}_${Date.now()}`;
    const type = verificationAccountType === "teacher" ? "teacher_email_change" : "registration_email_change";
    try {
        await setDoc(doc(db, "emailNotificationQueue", jobId), {
            uid: user.uid,
            type: type,
            recipient: verificationEmail,
            newRecipient: newEmail,
            priority: 1,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });
        watchVerificationQueue(jobId);
        verificationStatus.textContent = "修改郵件要求已加入佇列；新地址寄送成功後，原驗證碼才會失效。";
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "無法建立修改郵件任務，請稍後重試。";
        changeVerificationEmailBtn.disabled = currentAccountData.emailChangeUsed === true;
        resendVerificationBtn.disabled = currentAccountData.resendUsed === true || !currentAccountData.verificationSentAt;
    }
});

backToLoginFromVerificationBtn.addEventListener("click", async () => {
    if (stopVerificationUserListener) stopVerificationUserListener();
    if (stopVerificationQueueListener) stopVerificationQueueListener();
    stopQueueWaitClock();
    stopVerificationUserListener = null;
    stopVerificationQueueListener = null;
    verificationUid = null;
    verificationEmail = null;
    verificationQueueId = null;
    currentAccountData = {};
    document.body.classList.remove("email-verification-active");
    emailVerificationPanel.classList.add("hidden");
    await signOut(auth);
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    loginTab.classList.add("active");
    registerTab.classList.remove("active");
    message.hidden = false;
    message.textContent = "你可以稍後重新登入，繼續完成電子郵件驗證。";
});


// ===== 註冊前電子郵件服務須知 =====
const registrationNoticeModal = document.getElementById("registrationNoticeModal");
const registrationQuotaNumber = document.getElementById("registrationQuotaNumber");
const registrationQuotaTotal = document.getElementById("registrationQuotaTotal");
const registrationQuotaLoading = document.getElementById("registrationQuotaLoading");
const registrationQuotaFullMessage = document.getElementById("registrationQuotaFullMessage");
const registrationQuotaUnavailable = document.getElementById("registrationQuotaUnavailable");
const registrationNoticeCancel = document.getElementById("registrationNoticeCancel");
const registrationNoticeConfirm = document.getElementById("registrationNoticeConfirm");

const registrationNoticeCheckboxes = Array.from(
    document.querySelectorAll(".registration-notice-checkbox")
);

// 這是公開唯讀的名額資訊文件；使用者不可從前端修改。
const registrationQuotaRef = doc(db, "systemSettings", "emailRegistrationQuota");

let stopRegistrationQuotaListener = null;
let registrationQuotaReady = false;
let currentRegistrationSlots = null;
let registrationNoticeAccepted = false;

function setRegistrationNoticeItemsDisabled(disabled) {
    registrationNoticeCheckboxes.forEach((checkbox) => {
        if (disabled) checkbox.checked = false;
        checkbox.disabled = disabled;
        const item = checkbox.closest(".registration-notice-item");
        item?.classList.toggle("is-disabled", disabled);
    });
}

function updateRegistrationNoticeConfirm() {
    const allChecked = registrationNoticeCheckboxes.length > 0 &&
        registrationNoticeCheckboxes.every((checkbox) => checkbox.checked);

    const hasSlots = registrationQuotaReady &&
        Number.isInteger(currentRegistrationSlots) &&
        currentRegistrationSlots > 0;

    registrationNoticeConfirm.disabled = !(hasSlots && allChecked);

    if (!registrationQuotaReady) {
        registrationNoticeConfirm.title = "目前無法取得註冊名額，請稍後再試。";
    } else if (!hasSlots) {
        registrationNoticeConfirm.title = "目前註冊名額已滿，暫時無法繼續。";
    } else if (!allChecked) {
        registrationNoticeConfirm.title = "請先勾選所有注意事項。";
    } else {
        registrationNoticeConfirm.title = "確認已閱讀所有注意事項並繼續註冊。";
    }
}

function formatRegistrationResetTime(resetAtValue) {
    if (!resetAtValue) {
        return "名額恢復時間尚未公布，請稍後再試。";
    }

    const resetAt = typeof resetAtValue.toDate === "function"
        ? resetAtValue.toDate()
        : new Date(resetAtValue);

    if (Number.isNaN(resetAt.getTime())) {
        return "名額恢復時間尚未公布，請稍後再試。";
    }

    const difference = resetAt.getTime() - Date.now();

    if (difference <= 0) {
        return "系統正在更新名額，請稍後再試。";
    }

    const totalMinutes = Math.ceil(difference / 60000);
    const days = Math.floor(totalMinutes / 1440);
    const hours = Math.floor((totalMinutes % 1440) / 60);
    const minutes = totalMinutes % 60;

    const parts = [];
    if (days > 0) parts.push(`${days} 天`);
    if (hours > 0) parts.push(`${hours} 小時`);
    if (minutes > 0 || parts.length === 0) parts.push(`${minutes} 分鐘`);

    const formattedDate = resetAt.toLocaleString("zh-TW", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
    });

    return `約 ${parts.join(" ")} 後（預計 ${formattedDate} 恢復）`;
}

function showRegistrationQuotaUnavailable(messageText) {
    registrationQuotaReady = false;
    currentRegistrationSlots = null;

    registrationQuotaNumber.textContent = "--";
    registrationQuotaTotal.textContent = " / -- 位";
    registrationQuotaLoading.classList.add("hidden");
    registrationQuotaFullMessage.classList.add("hidden");
    registrationQuotaUnavailable.textContent = messageText;
    registrationQuotaUnavailable.classList.remove("hidden");

    setRegistrationNoticeItemsDisabled(true);
    updateRegistrationNoticeConfirm();
}

function openRegistrationNotice() {
    registrationNoticeAccepted = false;
    registrationQuotaReady = false;
    currentRegistrationSlots = null;

    registrationNoticeCheckboxes.forEach((checkbox) => {
        checkbox.checked = false;
    });

    registrationQuotaNumber.textContent = "--";
    registrationQuotaTotal.textContent = " / -- 位";
    registrationQuotaLoading.textContent = "正在取得目前名額……";
    registrationQuotaLoading.classList.remove("hidden");
    registrationQuotaFullMessage.classList.add("hidden");
    registrationQuotaUnavailable.classList.add("hidden");

    setRegistrationNoticeItemsDisabled(true);
    updateRegistrationNoticeConfirm();

    registrationNoticeModal.classList.remove("hidden");
    registrationNoticeModal.setAttribute("aria-hidden", "false");
    registrationNoticeModal.querySelector(".registration-notice-dialog")?.focus();

    if (stopRegistrationQuotaListener) {
        stopRegistrationQuotaListener();
        stopRegistrationQuotaListener = null;
    }

    // 監聽單一名額文件；文件更新時，彈窗數字會同步更新。
    stopRegistrationQuotaListener = onSnapshot(
        registrationQuotaRef,
        (snapshot) => {
            if (!snapshot.exists()) {
                showRegistrationQuotaUnavailable(
                    "目前尚未完成註冊名額設定，暫時無法開放註冊。"
                );
                return;
            }

            const data = snapshot.data();
            const remaining = Number(data.remainingRegistrations);
            const maximum = Number(data.maxRegistrations);

            if (
                !Number.isInteger(remaining) || remaining < 0 ||
                !Number.isInteger(maximum) || maximum < 1
            ) {
                showRegistrationQuotaUnavailable(
                    "註冊名額資料格式不正確，請稍後再試。"
                );
                return;
            }

            registrationQuotaReady = true;
            currentRegistrationSlots = remaining;

            registrationQuotaNumber.textContent = String(remaining);
            registrationQuotaTotal.textContent = ` / ${maximum} 位`;
            registrationQuotaLoading.classList.add("hidden");
            registrationQuotaUnavailable.classList.add("hidden");

            if (remaining <= 0) {
                registrationQuotaFullMessage.textContent =
                    `目前註冊名額已滿，請於${formatRegistrationResetTime(data.resetAt)}再嘗試。`;
                registrationQuotaFullMessage.classList.remove("hidden");
                setRegistrationNoticeItemsDisabled(true);
            } else {
                registrationQuotaFullMessage.classList.add("hidden");
                setRegistrationNoticeItemsDisabled(false);
            }

            updateRegistrationNoticeConfirm();
        },
        (error) => {
            console.error("讀取註冊名額失敗：", error);
            showRegistrationQuotaUnavailable(
                "目前無法讀取註冊名額，請稍後再試。"
            );
        }
    );
}

function closeRegistrationNotice() {
    registrationNoticeModal.classList.add("hidden");
    registrationNoticeModal.setAttribute("aria-hidden", "true");

    if (stopRegistrationQuotaListener) {
        stopRegistrationQuotaListener();
        stopRegistrationQuotaListener = null;
    }
}

registrationNoticeCheckboxes.forEach((checkbox) => {
    checkbox.addEventListener("change", updateRegistrationNoticeConfirm);
});

registrationNoticeCancel.addEventListener("click", () => {
    registrationNoticeAccepted = false;
    closeRegistrationNotice();

    // 取消後回到登入頁面。
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    loginTab.classList.add("active");
    registerTab.classList.remove("active");
    message.textContent = "";
});

registrationNoticeConfirm.addEventListener("click", () => {
    const allChecked = registrationNoticeCheckboxes.every(
        (checkbox) => checkbox.checked
    );

    if (
        !registrationQuotaReady ||
        currentRegistrationSlots <= 0 ||
        !allChecked
    ) {
        updateRegistrationNoticeConfirm();
        return;
    }

    registrationNoticeAccepted = true;
    closeRegistrationNotice();

    // 只有確認須知後，才顯示原本的註冊表單。
    loginForm.classList.add("hidden");
    registerForm.classList.remove("hidden");
    registerTab.classList.add("active");
    loginTab.classList.remove("active");
    message.textContent = "";
});



//registerForm.classList.add("hidden");
//loginForm.classList.add("hidden");

//身份
// const loginRole = document.getElementById("loginRole");

// loginRole.addEventListener("change", () => {
//     if (loginRole.value === "admin") {
//         message.textContent = "管理員身份需另外申請，目前尚未開放。";
//     } else {
//         message.textContent = "";
//     }
// });

// 切換到登入
loginTab.addEventListener("click", () => {
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");

    loginTab.classList.add("active");
    registerTab.classList.remove("active");

    message.textContent = "";
});

// 切換到註冊
// registerTab.addEventListener("click", () => {
//     registerForm.classList.remove("hidden");
//     loginForm.classList.add("hidden");

//     registerTab.classList.add("active");
//     loginTab.classList.remove("active");

//     message.textContent = "";
// });
registerTab.addEventListener("click", () => {
    // 先維持登入畫面，讀取須知與名額後才開放註冊表單。
    registerForm.classList.add("hidden");
    loginForm.classList.remove("hidden");
    registerTab.classList.remove("active");
    loginTab.classList.add("active");
    message.textContent = "";

    openRegistrationNotice();
});


// ===== 登入成功後判斷使用者身分 =====

// async function routeAfterLogin(userCredential) {

//     const user = userCredential.user;

//     // 先查詢學生資料
//     const studentRef = doc(db, "users", user.uid);
//     const studentSnap = await getDoc(studentRef);

//     if (studentSnap.exists()) {

//         const studentData = studentSnap.data();

//         // 確認是有效學生
//         if (
//             studentData.role === "student" &&
//             studentData.status === "active"
//         ) {

//             window.location.href = "../student/index.html";
//             return;
//         }

//         // 帳號存在，但不是有效學生帳號
//         await signOut(auth);

//         alert("此帳號目前沒有學生專區的使用權限。");
//         return;
//     }

//     // 找不到學生資料，再查詢是否為教師申請者
//     const teacherRef = doc(db, "teacherApplications", user.uid);
//     const teacherSnap = await getDoc(teacherRef);

//     if (teacherSnap.exists()) {

//         const teacherData = teacherSnap.data();

//         if (teacherData.status === "pending") {

//             await signOut(auth);

//             alert(
//                 "您的教師申請目前仍在審核中，尚未取得教師專區使用權限。"
//             );

//             return;
//         }
//     }

//     // 找不到任何有效身分資料
//     await signOut(auth);

//     alert(
//         "找不到此帳號的有效使用者資料，請聯絡管理員。"
//     );
// }

// async function routeAfterLogin(userCredential) {
//     const user = userCredential.user;
//     const studentRef = doc(db, "users", user.uid);
//     const studentSnap = await getDoc(studentRef);

//     if (studentSnap.exists()) {
//         const studentData = studentSnap.data();

//         if (studentData.role === "student" && studentData.status === "active") {
//             window.location.href = "../student/index.html";
//             return;
//         }

//         if (studentData.role === "student" && studentData.status === "pendingEmailVerification") {
//             showEmailVerificationPanel(user.uid, studentData.email);
//             return;
//         }

//         await signOut(auth);
//         alert("此帳號目前沒有學生專區的使用權限。");
//         return;
//     }

//     const teacherRef = doc(db, "teacherApplications", user.uid);
//     const teacherSnap = await getDoc(teacherRef);

//     if (teacherSnap.exists()) {
//         const teacherData = teacherSnap.data();
//         if (teacherData.status === "pending") {
//             await signOut(auth);
//             alert("您的教師申請目前仍在審核中，尚未取得教師專區使用權限。");
//             return;
//         }
//     }

//     await signOut(auth);
//     alert("找不到此帳號的有效使用者資料，請聯絡管理員。");
// }
async function routeAfterLogin(userCredential) {
    const user = userCredential.user;
    const studentSnap = await getDoc(doc(db, "users", user.uid));

    if (studentSnap.exists()) {
        const data = studentSnap.data();
        // emailVerified 為 undefined 的舊帳號仍可照原本方式登入。
        if (data.role === "student" && data.status === "active" && data.emailVerified !== false) {
            window.location.href = "../student/index.html";
            return;
        }
        if (data.role === "student" && data.status === "pendingEmailVerification") {
            showEmailVerificationPanel(user.uid, data.email, "student");
            return;
        }
        await signOut(auth);
        alert("此帳號目前沒有學生專區的使用權限。");
        return;
    }

    const teacherSnap = await getDoc(doc(db, "teacherApplications", user.uid));
    if (teacherSnap.exists()) {
        const data = teacherSnap.data();
        if (data.status === "pendingEmailVerification" && data.emailVerified !== true) {
            showEmailVerificationPanel(user.uid, data.email, "teacher");
            return;
        }
        // 舊教師申請資料若沒有 emailVerified 欄位，仍沿用原本的審核提示。
        if (data.status === "pending" && data.emailVerified !== false) {
            await signOut(auth);
            alert("您的教師申請目前仍在等待管理員審核。");
            return;
        }
    }

    await signOut(auth);
    alert("找不到此帳號的有效使用者資料，請聯絡管理員。");
}


// 學生註冊
// registerForm.addEventListener("submit", async (e) => {
//     e.preventDefault();

//     const name = document.getElementById("registerName").value.trim();
//     const username = document.getElementById("registerUsername").value.trim().toLowerCase();
//     const email = document.getElementById("registerEmail").value.trim();
//     const password = document.getElementById("registerPassword").value;


//     const user = userCredential.user;

//     const house = document.getElementById("registerHouse").value;

//     // 確認已選擇書院
//     const validHouses = ["馭風", "矽晶", "靛織", "曦華"];

//     console.log("選擇的書院：", house);
//     if (!validHouses.includes(house)) {
//         alert("請選擇所屬書院。");
//         return;
//     }

//     if (!registrationNoticeAccepted) {
//         message.textContent = "請先閱讀並確認電子郵件服務使用須知。";
//         openRegistrationNotice();
//         return;
//     }

//     message.textContent = "正在建立帳號……";

//     // 帳號格式檢查
//     if (!/^[a-z0-9_]{4,20}$/.test(username)) {
//         message.textContent = "帳號必須為 4～20 位英文、數字或底線。";
//         return;
//     }

//     try {
//         // 建立 Firebase Authentication 帳號
//         const authEmail = `${username}@uschool-login.invalid`;

//         const userCredential = await createUserWithEmailAndPassword(
//             auth,
//             authEmail,
//             password
//         );

        

//         // 將使用者資料儲存到 Firestore
//         await setDoc(doc(db, "users", user.uid), {
//             name: name,
//             username: username,
//             email: email,
//             house: house,
//             role: "student",
//             status: "active",
//             createdAt: new Date()
//         });

        

//         message.textContent = "註冊成功！歡迎使用";
        
//         console.log("[Register] Authentication 建立成功");

//         console.log(
//             "[Register] UID:",
//             userCredential.user.uid
//         );

//         await routeAfterLogin(userCredential);
//         console.log("登入使用者：", userData);
//         registerForm.reset();

//     } catch (error) {
//         console.error(error);

//         if (error.code === "auth/email-already-in-use") {
//             message.textContent = "這個帳號已經被使用了。";
//         } else if (error.code === "auth/weak-password") {
//             message.textContent = "密碼強度不足。";
//         } else {
//             message.textContent = "註冊失敗：" + error.message;
//         }
//     }
// });

// 學生註冊：先建立待驗證帳號，再加入 Email Queue。
// registerForm.addEventListener("submit", async (e) => {
//     e.preventDefault();

//     let createdAuthUser = null;
//     let profileCreated = false;

//     const name = document.getElementById("registerName").value.trim();
//     const username = document.getElementById("registerUsername").value.trim().toLowerCase();
//     const email = document.getElementById("registerEmail").value.trim().toLowerCase();
//     const password = document.getElementById("registerPassword").value;
//     const house = document.getElementById("registerHouse").value;
//     const validHouses = ["馭風", "矽晶", "靛織", "曦華"];

//     if (!registrationNoticeAccepted) {
//         message.textContent = "請先閱讀並確認電子郵件服務使用須知。";
//         openRegistrationNotice();
//         return;
//     }
//     if (!/^[a-z0-9_]{4,20}$/.test(username)) {
//         message.textContent = "帳號必須為 4～20 位英文、數字或底線。";
//         return;
//     }
//     if (!validHouses.includes(house)) {
//         message.textContent = "請選擇所屬書院。";
//         return;
//     }
//     if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
//         message.textContent = "請輸入有效的電子郵件地址。";
//         return;
//     }

//     message.textContent = "正在檢查註冊名額……";

//     try {
//         // 前端先做友善提示；真正的 20 人限制由 Apps Script Queue 扣除。
//         const quotaSnap = await getDoc(doc(db, "systemSettings", "emailRegistrationQuota"));
//         if (!quotaSnap.exists()) {
//             message.textContent = "目前無法取得註冊名額，暫時不能註冊。";
//             return;
//         }
//         const quotaData = quotaSnap.data();
//         const remaining = Number(quotaData.remainingRegistrations);
//         if (!Number.isInteger(remaining) || remaining < 0) {
//             message.textContent = "註冊名額資料異常，請稍後再試。";
//             return;
//         }
//         if (remaining <= 0) {
//             message.textContent = "本期註冊驗證名額已滿，請等待下一個名額週期。";
//             return;
//         }

//         message.textContent = "正在建立待驗證帳號……";
//         const authEmail = `${username}@uschool-login.invalid`;
//         const userCredential = await createUserWithEmailAndPassword(auth, authEmail, password);
//         const user = userCredential.user;
//         createdAuthUser = user;

//         await setDoc(doc(db, "users", user.uid), {
//             name: name,
//             username: username,
//             email: email,
//             house: house,
//             role: "student",
//             status: "pendingEmailVerification",
//             emailVerified: false,
//             createdAt: serverTimestamp(),
//             resendUsed: false,
//             emailChangeUsed: false
//         });
//         profileCreated = true;

//         const queueId = `registration_${user.uid}`;
//         await setDoc(doc(db, "emailNotificationQueue", queueId), {
//             uid: user.uid,
//             type: "registration_verification",
//             recipient: email,
//             priority: 0,
//             status: "pending",
//             attempts: 0,
//             createdAt: serverTimestamp()
//         });

//         registerForm.reset();
//         showEmailVerificationPanel(user.uid, email);
//     } catch (error) {
//         console.error("註冊流程失敗：", error);

//         // 若 Firebase Auth 已建立，但 Firestore 使用者文件完全沒建立，清理孤立 Auth 帳號。
//         if (createdAuthUser && !profileCreated) {
//             try {
//                 await deleteUser(createdAuthUser);
//             } catch (cleanupError) {
//                 console.error("清理未完成註冊帳號失敗：", cleanupError);
//             }
//         }

//         // 若使用者文件已建立，保留待驗證狀態，不要刪除帳號。
//         if (createdAuthUser && profileCreated) {
//             showEmailVerificationPanel(createdAuthUser.uid, email);
//             verificationStatus.textContent = "待驗證帳號已建立，但郵件任務建立時發生錯誤。請重新整理後登入；若仍未出現寄送任務，請聯絡管理員。";
//             return;
//         }

//         if (error.code === "auth/email-already-in-use") {
//             message.textContent = "這個使用者帳號已經被使用，請直接登入。";
//         } else if (error.code === "auth/weak-password") {
//             message.textContent = "密碼強度不足。";
//         } else if (error.code === "permission-denied") {
//             message.textContent = "目前 Firestore 權限尚未設定完成，請聯絡管理員。";
//         } else {
//             message.textContent = "註冊失敗：" + error.message;
//         }
//     }
// });
// 學生註冊：先讀取動態驗證名額，再建立待驗證帳號與 Queue 任務。
registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = document.getElementById("registerName").value.trim();
    const username = document.getElementById("registerUsername").value.trim().toLowerCase();
    const email = document.getElementById("registerEmail").value.trim().toLowerCase();
    const password = document.getElementById("registerPassword").value;
    const house = document.getElementById("registerHouse").value;

    if (!/^[a-z0-9_]{4,20}$/.test(username)) {
        message.textContent = "帳號必須為 4～20 位英文、數字或底線。";
        return;
    }

    const validHouses = ["馭風", "矽晶", "靛織", "曦華"];
    if (!validHouses.includes(house)) {
        message.textContent = "請選擇所屬書院。";
        return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        message.textContent = "請輸入有效的電子郵件地址。";
        return;
    }

    message.textContent = "正在檢查郵件驗證名額……";

    let user = null;
    let authCreated = false;
    let profileCreated = false;

    try {
        // 前端先檢查，避免名額已為 0 時建立不必要的 Auth 帳號。
        // 真正寄送前 Apps Script 仍會再檢查一次；不要把前端檢查當成權威鎖定。
        const quotaSnap = await getDoc(doc(db, "systemSettings", "emailRegistrationQuota"));
        if (!quotaSnap.exists()) {
            throw new Error("目前無法讀取郵件驗證名額，請稍後再試。請勿重複送出。 ");
        }
        const quotaData = quotaSnap.data();
        if (Number(quotaData.remainingRegistrations) < 1) {
            throw new Error("目前電子郵件驗證名額已用完，請等待通知系統恢復後再註冊。");
        }

        const authEmail = `${username}@uschool-login.invalid`;
        const userCredential = await createUserWithEmailAndPassword(auth, authEmail, password);
        user = userCredential.user;
        authCreated = true;

        await setDoc(doc(db, "users", user.uid), {
            name: name,
            username: username,
            email: email,
            house: house,
            role: "student",
            status: "pendingEmailVerification",
            emailVerified: false,
            resendUsed: false,
            emailChangeUsed: false,
            createdAt: serverTimestamp()
        });
        profileCreated = true;

        const queueId = `registration_${user.uid}`;
        await setDoc(doc(db, "emailNotificationQueue", queueId), {
            uid: user.uid,
            type: "registration_verification",
            recipient: email,
            priority: 0,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });

        registerForm.reset();
        showEmailVerificationPanel(user.uid, email, "student");
        console.log("[Register] 待驗證學生帳號建立成功，UID:", user.uid);
    } catch (error) {
        console.error("學生註冊流程失敗：", error);

        // 若 Auth 建立成功但 Firestore 個人資料尚未建立，嘗試清除不完整 Auth。
        // 若個人資料已建立，保留帳號；Queue 可由管理員檢查，不刪除使用者。
        if (authCreated && !profileCreated && user) {
            try {
                await deleteUser(user);
            } catch (cleanupError) {
                console.error("清理不完整 Auth 帳號失敗：", cleanupError);
            }
        }

        if (authCreated && profileCreated && user) {
            showEmailVerificationPanel(user.uid, email, "student");
            verificationStatus.textContent = "帳號已建立，但驗證郵件任務尚未成功建立。請不要重新註冊，請稍後重新登入或聯絡管理員。";
        } else if (error.code === "auth/email-already-in-use") {
            message.textContent = "這個使用者帳號已經被使用，請直接登入。";
        } else if (error.code === "auth/weak-password") {
            message.textContent = "密碼強度不足。";
        } else {
            message.textContent = "註冊失敗：" + (error.message || "請稍後再試。");
        }
    }
});

// 前往教師註冊頁面
document.getElementById("teacherRegisterBtn")
    .addEventListener("click", () => {
        window.location.href = "./register-teacher.html";
    });

// 使用者登入
loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const username = document.getElementById("loginUsername").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;
    //const selectedRole = document.getElementById("loginRole").value;

    message.textContent = "正在登入……";

    if (!/^[a-z0-9_]{4,20}$/.test(username)) {
        message.textContent = "帳號格式不正確。";
        return;
    }

    try {
        const authEmail = `${username}@uschool-login.invalid`;

        // 驗證帳號密碼
        const userCredential = await signInWithEmailAndPassword(
            auth,
            authEmail,
            password
        );

        const user = userCredential.user;

        // 讀取使用者資料
        const userDoc = await getDoc(doc(db, "users", user.uid));

        if (!userDoc.exists()) {
            await signOut(auth);
            message.textContent = "找不到使用者資料，請聯絡管理員。";
            return;
        }

        const userData = userDoc.data();

        // 檢查身份是否符合
        // if (userData.role !== selectedRole) {
        //     await signOut(auth);
        //     message.textContent = "登入身份與帳號設定不符。";
        //     return;
        // }

        // 檢查老師是否已通過審核
        if (userData.role === "teacher" && userData.status !== "approved") {
            await signOut(auth);
            message.textContent = "老師帳號尚未通過審核。";
            return;
        }

        message.textContent = "登入成功！歡迎回來，" + userData.name;

        console.log("登入使用者：", userData);

        //正式登入
        await routeAfterLogin(userCredential);
        // return;

    } catch (error) {
        console.error(error);

        if (
            error.code === "auth/invalid-credential" ||
            error.code === "auth/user-not-found" ||
            error.code === "auth/wrong-password"
        ) {
            message.textContent = "帳號或密碼錯誤。";
        } else {
            message.textContent = "登入失敗：" + error.message;
        }
        if (error.code === "auth/email-already-in-use") {
            alert("此使用者名稱已經註冊，請直接登入。");
            return;
}
    }
});
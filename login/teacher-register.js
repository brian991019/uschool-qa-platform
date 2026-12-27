import {
    createUserWithEmailAndPassword,
    deleteUser,
    signOut
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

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

const teacherForm = document.getElementById("teacherForm");
const teacherMessage = document.getElementById("teacherMessage");
const teacherStep1 = document.getElementById("teacherStep1");
const teacherStep2 = document.getElementById("teacherStep2");

const emailVerificationPanel = document.getElementById("emailVerificationPanel");
const verificationEmailLabel = document.getElementById("verificationEmailLabel");
const verificationStatus = document.getElementById("verificationStatus");
const emailVerificationForm = document.getElementById("emailVerificationForm");
const verificationCodeInput = document.getElementById("verificationCode");
const resendVerificationBtn = document.getElementById("resendVerificationBtn");
const changeVerificationEmailBtn = document.getElementById("changeVerificationEmailBtn");
const backToLoginFromVerificationBtn = document.getElementById("backToLoginFromVerificationBtn");
const verificationQueueProgress = document.getElementById("verificationQueueProgress");
const verificationProgressTrack = document.getElementById("verificationProgressTrack");
const verificationWaitHint = document.getElementById("verificationWaitHint");
const verificationElapsed = document.getElementById("verificationElapsed");
const verificationSupportCode = document.getElementById("verificationSupportCode");

let verificationUid = null;
let verificationEmail = null;
let verificationQueueId = null;
let currentTeacherData = {};
let stopTeacherListener = null;
let stopQueueListener = null;
let queueWaitTimer = null;
let queueWaitStartedAt = 0;
let submissionListenerStop = null;
let authUser = null;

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
            ? "已等待超過 3 分鐘。Apps Script 會定時觸發檢查佇列，並非即時寄送；執行時間可能浮動。任務會保留，不必重新註冊。超過 5 分鐘仍無更新時，請提供支援編號給管理員。"
            : "通常約 1–3 分鐘。Apps Script 每分鐘檢查郵件佇列，但 Google 不保證準時執行；離開頁面不會取消任務。";
    };
    update();
    queueWaitTimer = window.setInterval(update, 1000);
}

function watchTeacherQueue(jobId) {
    if (stopQueueListener) stopQueueListener();
    verificationQueueId = jobId;
    startQueueWaitClock();

    stopQueueListener = onSnapshot(doc(db, "emailNotificationQueue", jobId), (snapshot) => {
        if (!snapshot.exists()) {
            verificationStatus.textContent = "郵件任務尚未出現在佇列中，請稍後重新整理或聯絡管理員。";
            verificationSupportCode.textContent = `任務編號：${jobId.slice(-8).toUpperCase()}`;
            return;
        }
        const job = snapshot.data();
        verificationSupportCode.textContent = job.supportCode
            ? `支援編號：${job.supportCode}`
            : `任務編號：${jobId.slice(-8).toUpperCase()}`;

        if (["pending", "processing", "waiting_cooldown"].includes(job.status)) {
            verificationQueueProgress.hidden = false;
            verificationStatus.textContent = job.userMessage || "驗證郵件已加入佇列，等待處理。";
        } else if (job.status === "waiting_mail_quota") {
            verificationQueueProgress.hidden = false;
            verificationStatus.textContent = job.userMessage || "寄件額度暫時不足，任務已保留，系統會持續檢查。";
            verificationWaitHint.textContent = "Google 郵件額度採 24 小時週期，實際恢復時間以系統偵測為準。";
        } else if (job.status === "waiting_priority_quota") {
            verificationQueueProgress.hidden = false;
            verificationStatus.textContent = job.userMessage || "本期共用驗證優先名額已用完，任務仍保留在佇列中。";
        } else if (job.status === "sent") {
            stopQueueWaitClock();
            verificationStatus.textContent = job.userMessage || "驗證信已寄出，請檢查收件匣與垃圾郵件匣。";
            resendVerificationBtn.disabled = currentTeacherData.resendUsed === true || !currentTeacherData.verificationSentAt;
        } else if (job.status === "verification_completed") {
            stopQueueWaitClock();
            verificationStatus.textContent = "電子郵件驗證成功，教師申請等待管理員審核。";
        } else if (job.status === "failed") {
            stopQueueWaitClock(true);
            verificationStatus.textContent = (job.userMessage || "郵件任務處理失敗。") +
                (job.supportCode ? ` 支援編號：${job.supportCode}` : "");
        }
    }, (error) => {
        console.error("教師郵件佇列監聽失敗：", error);
        verificationStatus.textContent = "目前無法取得郵件狀態，請稍後重新整理。";
    });
}

function showTeacherVerificationPanel(uid, email) {
    verificationUid = uid;
    verificationEmail = String(email || "").trim().toLowerCase();
    verificationQueueId = `teacher_registration_${uid}`;
    verificationEmailLabel.textContent = `驗證信將寄送至：${verificationEmail}`;
    verificationStatus.textContent = "教師申請資料已建立，正在等待平台寄送驗證碼。";
    verificationCodeInput.value = "";
    resendVerificationBtn.disabled = true;
    changeVerificationEmailBtn.disabled = true;

    teacherStep1.classList.add("hidden");
    teacherStep2.classList.add("hidden");
    emailVerificationPanel.classList.remove("hidden");
    document.body.classList.add("email-verification-active");

    if (stopTeacherListener) stopTeacherListener();
    stopTeacherListener = onSnapshot(doc(db, "teacherApplications", uid), (snapshot) => {
        if (!snapshot.exists()) return;
        currentTeacherData = snapshot.data();
        if (currentTeacherData.email) {
            verificationEmail = String(currentTeacherData.email).toLowerCase();
            verificationEmailLabel.textContent = `驗證信將寄送至：${verificationEmail}`;
        }
        resendVerificationBtn.disabled = currentTeacherData.resendUsed === true || !currentTeacherData.verificationSentAt || currentTeacherData.emailVerified === true;
        changeVerificationEmailBtn.disabled = currentTeacherData.emailChangeUsed === true || currentTeacherData.emailVerified === true;

        if (currentTeacherData.status === "pending" && currentTeacherData.emailVerified === true) {
            stopQueueWaitClock();
            verificationStatus.textContent = "電子郵件驗證成功！教師申請已送交管理員審核。請返回登入頁。";
            emailVerificationForm.classList.add("hidden");
            resendVerificationBtn.disabled = true;
            changeVerificationEmailBtn.disabled = true;
        }
    }, (error) => {
        console.error("教師驗證狀態監聽失敗：", error);
        verificationStatus.textContent = "目前無法確認驗證狀態，請稍後重新整理。";
    });

    watchTeacherQueue(verificationQueueId);
}

// 第一步：確認基本資料完整。
document.getElementById("nextStepBtn").addEventListener("click", () => {
    const requiredFields = ["teacherName", "teacherUsername", "teacherEmail", "teacherPassword"];
    for (const id of requiredFields) {
        const field = document.getElementById(id);
        if (!field.reportValidity()) return;
    }
    teacherStep1.classList.add("hidden");
    teacherStep2.classList.remove("hidden");
    teacherMessage.textContent = "";
    window.scrollTo(0, 0);
});

document.getElementById("backStepBtn").addEventListener("click", () => {
    teacherStep2.classList.add("hidden");
    teacherStep1.classList.remove("hidden");
    teacherMessage.textContent = "";
    window.scrollTo(0, 0);
});

// 教師申請：先檢查共用驗證名額，再建立 pendingEmailVerification 申請資料。
teacherForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const name = document.getElementById("teacherName").value.trim();
    const username = document.getElementById("teacherUsername").value.trim().toLowerCase();
    const email = document.getElementById("teacherEmail").value.trim().toLowerCase();
    const password = document.getElementById("teacherPassword").value;
    const subjects = [...document.querySelectorAll('input[name="subjects"]:checked')].map(input => input.value);
    const counselor = document.getElementById("counselor").checked;
    const isRequiredCourseTeacher = document.getElementById("registerRequiredCourseTeacher").checked;

    if (!/^[a-z0-9_]{4,20}$/.test(username)) {
        teacherMessage.textContent = "帳號必須為 4～20 位英文、數字或底線。";
        return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        teacherMessage.textContent = "請輸入有效的電子郵件地址。";
        return;
    }
    if (subjects.length === 0 && !counselor && !isRequiredCourseTeacher) {
        teacherMessage.textContent = "請至少選擇一項服務項目。";
        return;
    }

    let accountCreated = false;
    let applicationCreated = false;
    teacherMessage.textContent = "正在檢查郵件驗證名額……";

    try {
        const quotaSnap = await getDoc(doc(db, "systemSettings", "emailRegistrationQuota"));
        if (!quotaSnap.exists()) throw new Error("目前無法讀取郵件驗證名額，請稍後再試。");
        const quota = quotaSnap.data();
        if (Number(quota.remainingRegistrations) < 1) {
            throw new Error("目前郵件驗證優先名額已用完，請等待系統恢復後再申請。");
        }

        const authEmail = `${username}@uschool-login.invalid`;
        const credential = await createUserWithEmailAndPassword(auth, authEmail, password);
        authUser = credential.user;
        accountCreated = true;

        await setDoc(doc(db, "teacherApplications", authUser.uid), {
            name,
            username,
            email,
            subjects,
            counselor,
            isRequiredCourseTeacher,
            status: "pendingEmailVerification",
            emailVerified: false,
            resendUsed: false,
            emailChangeUsed: false,
            createdAt: serverTimestamp()
        });
        applicationCreated = true;

        const queueId = `teacher_registration_${authUser.uid}`;
        await setDoc(doc(db, "emailNotificationQueue", queueId), {
            uid: authUser.uid,
            type: "teacher_registration_verification",
            recipient: email,
            priority: 0,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });

        teacherForm.reset();
        showTeacherVerificationPanel(authUser.uid, email);
    } catch (error) {
        console.error("教師註冊流程失敗：", error);
        if (accountCreated && !applicationCreated && authUser) {
            try { await deleteUser(authUser); }
            catch (cleanupError) { console.error("清理未完成教師帳號失敗：", cleanupError); }
        }
        if (accountCreated && applicationCreated && authUser) {
            showTeacherVerificationPanel(authUser.uid, email);
            verificationStatus.textContent = "教師申請資料已建立，但郵件任務建立失敗。請稍後重新登入查看，並提供支援編號給管理員。";
        } else if (error.code === "auth/email-already-in-use") {
            teacherMessage.textContent = "這個使用者帳號已經被使用，請返回登入頁。";
        } else if (error.code === "auth/weak-password") {
            teacherMessage.textContent = "密碼強度不足。";
        } else {
            teacherMessage.textContent = error.message || "教師申請失敗，請稍後再試。";
        }
    }
});

emailVerificationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) {
        verificationStatus.textContent = "登入狀態已失效，請返回登入後繼續。";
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
            accountType: "teacher",
            code,
            queueId: verificationQueueId,
            status: "pending",
            submittedAt: serverTimestamp()
        });
        if (submissionListenerStop) submissionListenerStop();
        submissionListenerStop = onSnapshot(submissionRef, (snapshot) => {
            if (!snapshot.exists()) return;
            const result = snapshot.data();
            if (["invalid", "expired", "locked", "not_ready", "failed"].includes(result.status)) {
                verificationStatus.textContent = result.resultMessage || "驗證未完成，請依提示重新操作。";
                if (submissionListenerStop) submissionListenerStop();
            } else if (result.status === "verified") {
                verificationStatus.textContent = result.resultMessage || "電子郵件驗證成功，等待管理員審核。";
                if (submissionListenerStop) submissionListenerStop();
            }
        }, (error) => {
            console.error("教師驗證提交監聽失敗：", error);
            verificationStatus.textContent = "無法取得驗證結果，請稍後重新登入查看。";
            if (submissionListenerStop) submissionListenerStop();
        });
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "提交驗證碼失敗，請稍後重試。";
    }
});

resendVerificationBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) return;
    if (!currentTeacherData.verificationSentAt) {
        resendVerificationBtn.disabled = true;
        verificationStatus.textContent = "第一封驗證信尚未成功寄出，目前不能重寄。請先等待佇列處理。";
        return;
    }
    if (currentTeacherData.resendUsed === true) {
        resendVerificationBtn.disabled = true;
        verificationStatus.textContent = "此帳號已使用過一次重新寄送機會。";
        return;
    }
    resendVerificationBtn.disabled = true;
    const jobId = `resend_teacher_${user.uid}_${Date.now()}`;
    try {
        await setDoc(doc(db, "emailNotificationQueue", jobId), {
            uid: user.uid,
            type: "teacher_registration_verification_resend",
            recipient: verificationEmail,
            priority: 1,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });
        watchTeacherQueue(jobId);
        verificationStatus.textContent = "重新寄送要求已排入佇列，會消耗共用的 20 次驗證優先名額。";
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "無法建立重新寄送任務，請稍後重試。";
        resendVerificationBtn.disabled = currentTeacherData.resendUsed === true || !currentTeacherData.verificationSentAt;
    }
});

changeVerificationEmailBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) return;
    if (currentTeacherData.emailChangeUsed === true) {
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
    const jobId = `email_change_teacher_${user.uid}_${Date.now()}`;
    try {
        await setDoc(doc(db, "emailNotificationQueue", jobId), {
            uid: user.uid,
            type: "teacher_email_change",
            recipient: verificationEmail,
            newRecipient: newEmail,
            priority: 1,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });
        watchTeacherQueue(jobId);
        verificationStatus.textContent = "修改郵件要求已加入佇列；新地址寄送成功後才會取代原地址。";
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "無法建立修改郵件任務，請稍後重試。";
        changeVerificationEmailBtn.disabled = currentTeacherData.emailChangeUsed === true;
        resendVerificationBtn.disabled = currentTeacherData.resendUsed === true || !currentTeacherData.verificationSentAt;
    }
});

backToLoginFromVerificationBtn.addEventListener("click", async () => {
    if (stopTeacherListener) stopTeacherListener();
    if (stopQueueListener) stopQueueListener();
    if (submissionListenerStop) submissionListenerStop();
    stopQueueWaitClock();
    await signOut(auth);
    window.location.href = "./index.html";
});

// import {
//     createUserWithEmailAndPassword,
//     deleteUser
// } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

import {
    createUserWithEmailAndPassword,
    deleteUser
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

// import {
//     doc,
//     setDoc,
//     serverTimestamp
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

import { auth, db } from "../login/firebase.js";

const teacherForm = document.getElementById("teacherForm");
const teacherMessage = document.getElementById("teacherMessage");
// 取得兩個畫面
const teacherStep1 = document.getElementById("teacherStep1");
const teacherStep2 = document.getElementById("teacherStep2");

// ===== Email 註冊驗證 =====
const emailVerificationPanel = document.getElementById("emailVerificationPanel");
const verificationEmailLabel = document.getElementById("verificationEmailLabel");
const verificationStatus = document.getElementById("verificationStatus");
const emailVerificationForm = document.getElementById("emailVerificationForm");
const verificationCodeInput = document.getElementById("verificationCode");
const resendVerificationBtn = document.getElementById("resendVerificationBtn");
const backToLoginFromVerificationBtn = document.getElementById("backToLoginFromVerificationBtn");

let stopVerificationUserListener = null;
let stopVerificationQueueListener = null;
let verificationRedirecting = false;
let verificationUid = null;
let verificationEmail = null;
let verificationQueueId = null;

function showEmailVerificationPanel(uid, email) {
    verificationUid = uid;
    verificationEmail = String(email || "").trim().toLowerCase();
    verificationQueueId = `registration_${uid}`;
    verificationRedirecting = false;

    loginForm.classList.add("hidden");
    registerForm.classList.add("hidden");
    emailVerificationPanel.classList.remove("hidden");
    document.body.classList.add("email-verification-active");
    verificationEmailLabel.textContent = `驗證信將寄送至：${verificationEmail}`;
    verificationStatus.textContent = "註冊資料已建立，正在等待平台寄送驗證碼。請稍候，並留意垃圾郵件匣。";
    verificationCodeInput.value = "";
    resendVerificationBtn.disabled = true;

    if (stopVerificationUserListener) stopVerificationUserListener();
    if (stopVerificationQueueListener) stopVerificationQueueListener();

    const userRef = doc(db, "users", uid);
    stopVerificationUserListener = onSnapshot(userRef, (snapshot) => {
        if (!snapshot.exists()) return;
        const data = snapshot.data();

        if (data.status === "active" && data.emailVerified === true && !verificationRedirecting) {
            verificationRedirecting = true;
            verificationStatus.textContent = "電子郵件驗證成功！正在進入學生專區……";
            window.location.href = "../student/index.html";
        }
    }, (error) => {
        console.error("監聽驗證帳號狀態失敗：", error);
        verificationStatus.textContent = "目前無法確認驗證狀態，請重新整理後登入查看。";
    });

    const queueRef = doc(db, "emailNotificationQueue", verificationQueueId);
    stopVerificationQueueListener = onSnapshot(queueRef, (snapshot) => {
        if (!snapshot.exists()) {
            verificationStatus.textContent = "帳號資料已建立，但郵件任務尚未出現在佇列中。請稍後重新登入或聯絡管理員。";
            return;
        }

        const status = snapshot.data().status;
        if (status === "sent") {
            resendVerificationBtn.disabled = false;
            verificationStatus.textContent = "驗證信已寄出！請檢查收件匣、垃圾郵件匣及其他分類。驗證碼 10 分鐘內有效。";
        } else if (status === "waiting_mail_quota") {
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = "目前郵件寄送額度暫時不足，已保留你的驗證任務，額度恢復後會自動寄送。";
        } else if (status === "waiting_registration_quota") {
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = "本期註冊驗證名額已用完，你的任務正在等候下一個名額週期。";
        } else if (status === "processing" || status === "pending") {
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = "驗證信正在排隊處理，請稍候。";
        } else if (status === "failed") {
            resendVerificationBtn.disabled = true;
            verificationStatus.textContent = "驗證郵件暫時無法寄送，請稍後使用重新寄送功能。";
        }
    }, (error) => {
        console.error("監聽郵件任務失敗：", error);
        verificationStatus.textContent = "目前無法取得郵件狀態，請稍後重新整理。";
    });
}

// 使用者送出驗證碼：建立一筆提交紀錄，由 Apps Script 後端比對私有雜湊。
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
            code: code,
            queueId: verificationQueueId,
            status: "pending",
            submittedAt: serverTimestamp()
        });

        let stopSubmissionListener = function () {};
        stopSubmissionListener = onSnapshot(submissionRef, (snapshot) => {
            if (!snapshot.exists()) return;
            const result = snapshot.data();
            if (result.status === "invalid") {
                verificationStatus.textContent = result.resultMessage || "驗證碼不正確，請再試一次。";
                stopSubmissionListener();
            } else if (result.status === "expired") {
                verificationStatus.textContent = result.resultMessage || "驗證碼已過期，請重新寄送。";
                stopSubmissionListener();
            } else if (result.status === "locked") {
                verificationStatus.textContent = result.resultMessage || "驗證錯誤次數已達上限，請重新寄送。";
                stopSubmissionListener();
            } else if (result.status === "not_ready") {
                verificationStatus.textContent = result.resultMessage || "驗證郵件尚未準備完成，請稍後再試。";
                stopSubmissionListener();
            } else if (result.status === "verified") {
                verificationStatus.textContent = "驗證成功！正在進入學生專區……";
                stopSubmissionListener();
            } else if (result.status === "failed") {
                verificationStatus.textContent = result.resultMessage || "驗證處理失敗，請聯絡管理員。";
                stopSubmissionListener();
            }
        }, (error) => {
            console.error("監聽驗證提交失敗：", error);
            verificationStatus.textContent = "無法取得驗證結果，請稍後重新登入查看。";
            stopSubmissionListener();
        });
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "提交驗證碼失敗：" + error.message;
    }
});

// 重寄不會再次扣除「首次註冊名額」，但仍會消耗 Google 郵件收件者配額。
resendVerificationBtn.addEventListener("click", async () => {
    const user = auth.currentUser;
    if (!user || user.uid !== verificationUid) {
        verificationStatus.textContent = "登入狀態已失效，請重新登入後繼續。";
        return;
    }

    resendVerificationBtn.disabled = true;
    verificationStatus.textContent = "正在將重新寄送要求加入佇列……";

    try {
        const jobId = `resend_${user.uid}_${Date.now()}`;
        await setDoc(doc(db, "emailNotificationQueue", jobId), {
            uid: user.uid,
            type: "registration_verification_resend",
            recipient: verificationEmail,
            priority: 1,
            status: "pending",
            attempts: 0,
            createdAt: serverTimestamp()
        });
        verificationStatus.textContent = "重新寄送要求已排入佇列。系統有 60 秒冷卻時間，且每個帳號最多重新寄送 3 次。";
        window.setTimeout(() => {
            resendVerificationBtn.disabled = false;
        }, 65000);
    } catch (error) {
        console.error(error);
        verificationStatus.textContent = "無法建立重新寄送任務：" + error.message;
        resendVerificationBtn.disabled = false;
    }
});

backToLoginFromVerificationBtn.addEventListener("click", async () => {
    if (stopVerificationUserListener) stopVerificationUserListener();
    if (stopVerificationQueueListener) stopVerificationQueueListener();
    stopVerificationUserListener = null;
    stopVerificationQueueListener = null;
    verificationUid = null;
    verificationEmail = null;
    verificationQueueId = null;
    document.body.classList.remove("email-verification-active");
    emailVerificationPanel.classList.add("hidden");
    await signOut(auth);
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    loginTab.classList.add("active");
    registerTab.classList.remove("active");
    message.textContent = "你可以稍後重新登入，繼續完成電子郵件驗證。";
});

// 下一步
document.getElementById("nextStepBtn")
    .addEventListener("click", () => {

        // 檢查基本資料是否填寫完整
        if (!teacherForm.reportValidity()) {
            return;
        }

        // 切換到第二頁
        teacherStep1.classList.add("hidden");
        teacherStep2.classList.remove("hidden");

        // 清除提示訊息
        teacherMessage.textContent = "";

        // 捲動到頁面頂端
        window.scrollTo(0, 0);
    });

// 上一步
document.getElementById("backStepBtn")
    .addEventListener("click", () => {

        teacherStep2.classList.add("hidden");
        teacherStep1.classList.remove("hidden");

        teacherMessage.textContent = "";

        window.scrollTo(0, 0);
    });

teacherForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = document.getElementById("teacherName").value.trim();
    const username = document.getElementById("teacherUsername").value.trim().toLowerCase();
    const email = document.getElementById("teacherEmail").value.trim();
    const password = document.getElementById("teacherPassword").value;

    const subjects = [
        ...document.querySelectorAll('input[name="subjects"]:checked')
    ].map(input => input.value);

    const counselor = document.getElementById("counselor").checked;
    const isRequiredCourseTeacher = document.getElementById("registerRequiredCourseTeacher").checked;

    if (!/^[a-z0-9_]{4,20}$/.test(username)) {
        teacherMessage.textContent = "帳號格式不正確。";
        return;
    }

    if (subjects.length === 0 && !counselor && !isRequiredCourseTeacher) {
        teacherMessage.textContent = "請至少選擇一項服務項目。";
        return;
    }

    teacherMessage.textContent = "正在提交申請……";

    let user = null;

    try {
        const authEmail = `${username}@uschool-login.invalid`;

        // 建立 Firebase 帳號
        const credential = await createUserWithEmailAndPassword(
            auth,
            authEmail,
            password
        );

        user = credential.user;

        
        // 儲存教師申請
        // await setDoc(
        //     doc(db, "teacherApplications", user.uid),
        //     {
        //         name,
        //         username,
        //         email,
        //         subjects,
        //         counselor,
        //         isRequiredCourseTeacher,
        //         status: "pending",
        //         createdAt: serverTimestamp()
        //     }
        // );


        const applicationData = {
            name,
            username,
            email,
            subjects,
            counselor,
            isRequiredCourseTeacher,
            status: "pending",
            createdAt: serverTimestamp()
        };

        // ===== Firebase 診斷 =====

        console.log("Firebase Project:", db.app.options.projectId);

        console.log("目前登入 UID:", auth.currentUser?.uid);

        console.log("申請 UID:", user.uid);

        console.log("資料欄位:", Object.keys(applicationData));

        console.log("科目數量:", subjects.length);

        console.log("counselor:", typeof counselor, counselor);

        console.log(
            "isRequiredCourseTeacher:",
            typeof isRequiredCourseTeacher,
            isRequiredCourseTeacher
        );

        // ===== 寫入 Firestore =====

        await setDoc(
            doc(db, "teacherApplications", user.uid),
            applicationData
        );

        console.log("教師申請資料寫入成功！");


        teacherMessage.textContent =
            "申請已送出！請等待管理員審核。";

        teacherForm.reset();

    } catch (error) {
        console.error(error);

        // 如果帳號建立成功但申請資料寫入失敗，
        // 嘗試刪除剛建立的帳號，避免留下不完整帳號。
        if (user) {
            try {
                await deleteUser(user);
            } catch (deleteError) {
                console.error("帳號清理失敗：", deleteError);
            }
        }

        if (error.code === "auth/email-already-in-use") {
            teacherMessage.textContent = "這個帳號已經被使用。";
        } else {
            teacherMessage.textContent =
                "申請失敗：" + error.message;
        }
    }
});
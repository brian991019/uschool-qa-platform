import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

// import {
//     doc,
//     setDoc,
//     getDoc
// } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

import {
    doc,
    setDoc,
    getDoc,
    onSnapshot
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

import { auth, db } from "./firebase.js";

const loginTab = document.getElementById("loginTab");
const registerTab = document.getElementById("registerTab");

const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

const message = document.getElementById("message");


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

async function routeAfterLogin(userCredential) {

    const user = userCredential.user;

    // 先查詢學生資料
    const studentRef = doc(db, "users", user.uid);
    const studentSnap = await getDoc(studentRef);

    if (studentSnap.exists()) {

        const studentData = studentSnap.data();

        // 確認是有效學生
        if (
            studentData.role === "student" &&
            studentData.status === "active"
        ) {

            window.location.href = "../student/index.html";
            return;
        }

        // 帳號存在，但不是有效學生帳號
        await signOut(auth);

        alert("此帳號目前沒有學生專區的使用權限。");
        return;
    }

    // 找不到學生資料，再查詢是否為教師申請者
    const teacherRef = doc(db, "teacherApplications", user.uid);
    const teacherSnap = await getDoc(teacherRef);

    if (teacherSnap.exists()) {

        const teacherData = teacherSnap.data();

        if (teacherData.status === "pending") {

            await signOut(auth);

            alert(
                "您的教師申請目前仍在審核中，尚未取得教師專區使用權限。"
            );

            return;
        }
    }

    // 找不到任何有效身分資料
    await signOut(auth);

    alert(
        "找不到此帳號的有效使用者資料，請聯絡管理員。"
    );
}


// 學生註冊
registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = document.getElementById("registerName").value.trim();
    const username = document.getElementById("registerUsername").value.trim().toLowerCase();
    const email = document.getElementById("registerEmail").value.trim();
    const password = document.getElementById("registerPassword").value;


    const user = userCredential.user;

    const house = document.getElementById("registerHouse").value;

    // 確認已選擇書院
    const validHouses = ["馭風", "矽晶", "靛織", "曦華"];

    console.log("選擇的書院：", house);
    if (!validHouses.includes(house)) {
        alert("請選擇所屬書院。");
        return;
    }

    if (!registrationNoticeAccepted) {
        message.textContent = "請先閱讀並確認電子郵件服務使用須知。";
        openRegistrationNotice();
        return;
    }

    message.textContent = "正在建立帳號……";

    // 帳號格式檢查
    if (!/^[a-z0-9_]{4,20}$/.test(username)) {
        message.textContent = "帳號必須為 4～20 位英文、數字或底線。";
        return;
    }

    try {
        // 建立 Firebase Authentication 帳號
        const authEmail = `${username}@uschool-login.invalid`;

        const userCredential = await createUserWithEmailAndPassword(
            auth,
            authEmail,
            password
        );

        

        // 將使用者資料儲存到 Firestore
        await setDoc(doc(db, "users", user.uid), {
            name: name,
            username: username,
            email: email,
            house: house,
            role: "student",
            status: "active",
            createdAt: new Date()
        });

        

        message.textContent = "註冊成功！歡迎使用";
        
        console.log("[Register] Authentication 建立成功");

        console.log(
            "[Register] UID:",
            userCredential.user.uid
        );

        await routeAfterLogin(userCredential);
        console.log("登入使用者：", userData);
        registerForm.reset();

    } catch (error) {
        console.error(error);

        if (error.code === "auth/email-already-in-use") {
            message.textContent = "這個帳號已經被使用了。";
        } else if (error.code === "auth/weak-password") {
            message.textContent = "密碼強度不足。";
        } else {
            message.textContent = "註冊失敗：" + error.message;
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
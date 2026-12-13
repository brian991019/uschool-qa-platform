// ===== Uschool 帳號設定（第二階段：Firebase Authentication + Firestore） =====
// Firebase 初始化檔位於 ../login/firebase.js，勿改成根目錄路徑。

import { auth, db } from "../login/firebase.js";

import {
    onAuthStateChanged,
    EmailAuthProvider,
    reauthenticateWithCredential,
    updatePassword
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

import {
    collection,
    doc,
    getDoc,
    getDocs,
    serverTimestamp,
    writeBatch
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const settingsButton = document.getElementById("accountSettingsButton");
const settingsModal = document.getElementById("accountSettingsModal");
const settingsBackButton = document.getElementById("accountSettingsBack");
const settingsDiscardButton = document.getElementById("accountSettingsDiscard");
const settingsSaveButton = document.getElementById("accountSettingsSave");
const settingsStatus = document.getElementById("accountSettingsStatus");

const sideTabs = [...document.querySelectorAll("[data-settings-page]")];
const panels = {
    about: document.getElementById("accountAboutPanel"),
    settings: document.getElementById("accountPreferencesPanel")
};
const pageTitle = document.getElementById("accountSettingsPageTitle");
const pageDescription = document.getElementById("accountSettingsPageDescription");

const nameInput = document.getElementById("settingsDisplayName");
const usernameInput = document.getElementById("settingsUsername");
const primaryEmailInput = document.getElementById("primaryNotificationEmail");
const primaryNotifications = document.querySelector(".as-primary-notifications");
const additionalEmailList = document.getElementById("additionalEmailList");
const addEmailButton = document.getElementById("addNotificationEmail");
const additionalEmailTemplate = document.getElementById("additionalEmailTemplate");

const passwordForm = document.getElementById("passwordChangeForm");
const currentPasswordInput = document.getElementById("currentPassword");
const newPasswordInput = document.getElementById("newPassword");
const confirmNewPasswordInput = document.getElementById("confirmNewPassword");

const notificationTypes = [
    { key: "questionReplies", label: "我的提問收到教師回覆", enabled: true },
    { key: "questionComments", label: "我的提問收到同學留言", enabled: true },
    { key: "directMessages", label: "收到站內訊息（功能規劃中）", enabled: false },
    { key: "systemAnnouncements", label: "平台公告與重要通知", enabled: true }
];

const DEFAULT_CHANNELS = Object.fromEntries(
    notificationTypes.map(type => [type.key, false])
);

let currentUser = null;
let currentUserProfile = null;
let savedAdditionalEmails = [];
let pendingDeleteEmails = new Set();
let authLoadVersion = 0;
let settingsLoaded = false;

function setStatus(message, isError = false) {
    if (!settingsStatus) return;
    settingsStatus.textContent = message;
    settingsStatus.classList.toggle("as-status-error", isError);
}

function setSettingsPage(pageName) {
    const isAbout = pageName === "about";

    sideTabs.forEach(tab => {
        const active = tab.dataset.settingsPage === pageName;
        tab.classList.toggle("active", active);
        tab.setAttribute("aria-current", active ? "page" : "false");
    });

    Object.entries(panels).forEach(([key, panel]) => {
        panel.classList.toggle("hidden", key !== pageName);
    });

    pageTitle.textContent = isAbout ? "關於我" : "設置";
    pageDescription.textContent = isAbout
        ? "查看目前的帳號等級與平台積分。"
        : "修改密碼，以及管理通知郵箱與接收偏好。";

    settingsSaveButton.disabled = isAbout || !settingsLoaded;
    settingsDiscardButton.disabled = isAbout || !settingsLoaded;
    setStatus("");
}

function getUserDocRef(uid) {
    return doc(db, "users", uid);
}

function getPrimaryPreferencesRef(uid) {
    return doc(db, "users", uid, "notificationSettings", "email");
}

function getAdditionalEmailsCollection(uid) {
    return collection(db, "users", uid, "notificationEmails");
}

function getAdditionalEmailRef(uid, normalizedAddress) {
    // 將小寫標準化的郵箱地址直接作為文件 ID，確保相同地址使用同一個文件位置。
    return doc(db, "users", uid, "notificationEmails", normalizedAddress);
}

function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
}

function isEmailLike(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function createNotificationOptions(namePrefix) {
    const wrapper = document.createElement("div");
    wrapper.className = "as-notification-options";

    notificationTypes.forEach(type => {
        const label = document.createElement("label");
        label.className = "as-check-option";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = `${namePrefix}-${type.key}`;
        input.value = type.key;
        input.dataset.notificationType = type.key;
        input.disabled = !type.enabled;

        const text = document.createElement("span");
        text.textContent = type.label;
        label.append(input, text);
        wrapper.appendChild(label);
    });

    return wrapper;
}

function readChannels(container) {
    const channels = { ...DEFAULT_CHANNELS };
    if (!container) return channels;

    container.querySelectorAll("input[data-notification-type]").forEach(input => {
        channels[input.dataset.notificationType] = input.disabled ? false : input.checked;
    });

    return channels;
}

function applyChannels(container, channels = {}) {
    if (!container) return;

    container.querySelectorAll("input[data-notification-type]").forEach(input => {
        input.checked = Boolean(channels[input.dataset.notificationType]);
    });
}

function createAdditionalEmailRow({
    address = "",
    channels = DEFAULT_CHANNELS,
    verificationStatus = "pending",
    persisted = false
} = {}) {
    const row = additionalEmailTemplate.content.firstElementChild.cloneNode(true);
    const emailInput = row.querySelector(".as-additional-email-input");
    const removeButton = row.querySelector(".as-remove-email");
    const errorMessage = row.querySelector(".as-email-error");
    const emailOptions = row.querySelector(".as-email-notifications-inner");

    emailInput.value = address;
    emailInput.readOnly = persisted;
    row.dataset.persisted = persisted ? "true" : "false";
    row.dataset.address = normalizeEmail(address);

    const status = document.createElement("span");
    status.className = `as-email-state ${verificationStatus === "verified" ? "is-verified" : "is-pending"}`;
    status.textContent = verificationStatus === "verified" ? "已驗證" : "待驗證";
    row.querySelector(".as-email-card-header").insertBefore(
        status,
        removeButton
    );

    emailOptions.appendChild(createNotificationOptions(`additional-${row.dataset.address || "new"}`));
    applyChannels(emailOptions, channels);

    if (persisted) {
        emailInput.setAttribute("aria-label", `已保存的附加郵箱 ${address}`);
    }

    removeButton.addEventListener("click", () => {
        const savedAddress = row.dataset.address;
        if (row.dataset.persisted === "true" && savedAddress) {
            pendingDeleteEmails.add(savedAddress);
        }
        row.remove();
    });

    emailInput.addEventListener("input", () => {
        errorMessage.textContent = "";
        emailInput.setCustomValidity("");
    });

    emailInput.addEventListener("blur", () => validateEmailInput(emailInput, row, errorMessage));

    return row;
}

function validateEmailInput(input, row, errorMessage) {
    const value = normalizeEmail(input.value);
    if (!value) {
        errorMessage.textContent = "";
        input.setCustomValidity("");
        return true;
    }

    if (!isEmailLike(value) || !input.checkValidity()) {
        errorMessage.textContent = "請輸入有效的電子郵件地址。";
        input.setCustomValidity("電子郵件格式不正確。");
        return false;
    }

    const primary = normalizeEmail(primaryEmailInput.value);
    const duplicates = [...additionalEmailList.querySelectorAll(".as-additional-email-row")]
        .filter(otherRow => otherRow !== row)
        .some(otherRow => normalizeEmail(otherRow.querySelector(".as-additional-email-input")?.value) === value);

    if (value === primary || duplicates) {
        errorMessage.textContent = "這個郵箱已經是主要郵箱或已經新增過。";
        input.setCustomValidity("郵箱不可重複。");
        return false;
    }

    errorMessage.textContent = "";
    input.setCustomValidity("");
    return true;
}

function renderAdditionalEmails() {
    additionalEmailList.replaceChildren();
    savedAdditionalEmails.forEach(record => {
        const row = createAdditionalEmailRow({
            address: record.address,
            channels: record.channels || DEFAULT_CHANNELS,
            verificationStatus: record.verificationStatus || "pending",
            persisted: true
        });
        additionalEmailList.appendChild(row);
    });
}

function clearPasswordFields() {
    passwordForm.reset();
}

function resetUnsavedChanges() {
    clearPasswordFields();
    pendingDeleteEmails.clear();
    loadAccountSettings().then(() => {
        setStatus("已清除尚未保存的修改。");
    });
}

async function loadAccountSettings() {
    const user = auth.currentUser;
    const loadVersion = ++authLoadVersion;
    settingsLoaded = false;
    settingsSaveButton.disabled = true;
    settingsDiscardButton.disabled = true;

    if (!user) {
        currentUser = null;
        currentUserProfile = null;
        savedAdditionalEmails = [];
        primaryEmailInput.value = "";
        nameInput.value = "";
        usernameInput.value = "";
        additionalEmailList.replaceChildren();
        applyChannels(primaryNotifications, DEFAULT_CHANNELS);
        setStatus("請先登入有效的學生帳號。", true);
        return;
    }

    try {
        const profileSnapshot = await getDoc(getUserDocRef(user.uid));
        if (loadVersion !== authLoadVersion) return;

        if (!profileSnapshot.exists()) {
            throw new Error("找不到使用者資料，請重新登入或聯絡管理員。");
        }

        const profile = profileSnapshot.data();
        if (profile.role !== "student" || profile.status !== "active") {
            throw new Error("此帳號沒有學生專區的存取權限。");
        }

        const [preferencesSnapshot, additionalSnapshot] = await Promise.all([
            getDoc(getPrimaryPreferencesRef(user.uid)),
            getDocs(getAdditionalEmailsCollection(user.uid))
        ]);
        if (loadVersion !== authLoadVersion) return;

        currentUser = user;
        currentUserProfile = profile;
        nameInput.value = profile.name || "";
        usernameInput.value = profile.username || "";

        // 這是註冊時存入 users/{uid}.email 的聯絡郵箱。
        // 不使用 auth.currentUser.email，因為目前登入識別可能是 username@uschool-login.invalid。
        primaryEmailInput.value = profile.email || "";

        const primaryChannels = preferencesSnapshot.exists()
            ? preferencesSnapshot.data().channels || DEFAULT_CHANNELS
            : DEFAULT_CHANNELS;
        applyChannels(primaryNotifications, primaryChannels);

        savedAdditionalEmails = additionalSnapshot.docs.map(snapshot => ({
            id: snapshot.id,
            ...snapshot.data()
        })).sort((a, b) => String(a.address || a.id).localeCompare(String(b.address || b.id)));

        pendingDeleteEmails.clear();
        renderAdditionalEmails();
        settingsLoaded = true;
        const settingsPanelIsActive = !panels.settings.classList.contains("hidden");
        settingsSaveButton.disabled = !settingsPanelIsActive;
        settingsDiscardButton.disabled = !settingsPanelIsActive;
        setStatus("帳號資料已載入。郵箱偏好可保存；新增郵箱目前會先標記為待驗證。");
    } catch (error) {
        console.error("載入帳號設定失敗：", error);
        setStatus(error.message || "無法載入帳號設定，請確認 Firestore 權限。", true);
    }
}

function getDraftRows() {
    return [...additionalEmailList.querySelectorAll(".as-additional-email-row")];
}

function validateAllEmailRows() {
    const primaryEmail = normalizeEmail(primaryEmailInput.value);
    if (!primaryEmail || !isEmailLike(primaryEmail)) {
        setStatus("目前帳號沒有有效的主要郵箱資料。請先確認註冊資料。", true);
        return null;
    }

    const seen = new Set([primaryEmail, ...pendingDeleteEmails]);
    const rows = [];

    for (const row of getDraftRows()) {
        const input = row.querySelector(".as-additional-email-input");
        const errorMessage = row.querySelector(".as-email-error");
        const address = normalizeEmail(input.value);

        if (!address) continue;
        if (!validateEmailInput(input, row, errorMessage)) {
            input.reportValidity();
            return null;
        }
        if (seen.has(address)) {
            errorMessage.textContent = "主要郵箱與附加郵箱不可重複。";
            setStatus("發現重複郵箱，請先修正。", true);
            return null;
        }
        seen.add(address);

        rows.push({
            row,
            address,
            persisted: row.dataset.persisted === "true",
            channels: readChannels(row.querySelector(".as-email-notifications-inner"))
        });
    }

    return { primaryEmail, rows };
}

async function saveEmailPreferences() {
    if (!currentUser || !currentUserProfile || !settingsLoaded) {
        setStatus("帳號資料尚未載入完成，請稍後再試。", true);
        return;
    }

    const validated = validateAllEmailRows();
    if (!validated) return;

    const { primaryEmail, rows } = validated;
    const uid = currentUser.uid;
    const batch = writeBatch(db);

    const primaryRef = getPrimaryPreferencesRef(uid);
    batch.set(primaryRef, {
        channels: readChannels(primaryNotifications),
        updatedAt: serverTimestamp()
    }, { merge: true });

    rows.forEach(({ address, persisted, channels }) => {
        const emailRef = getAdditionalEmailRef(uid, address);

        if (persisted) {
            batch.set(emailRef, {
                channels,
                updatedAt: serverTimestamp()
            }, { merge: true });
        } else {
            batch.set(emailRef, {
                address,
                channels,
                verificationStatus: "pending",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
        }
    });

    pendingDeleteEmails.forEach(address => {
        batch.delete(getAdditionalEmailRef(uid, address));
    });

    settingsSaveButton.disabled = true;
    settingsDiscardButton.disabled = true;
    setStatus("正在保存通知郵箱設定……");

    try {
        await batch.commit();
        await loadAccountSettings();

        const newlyAdded = rows.filter(row => !row.persisted).length;
        const message = newlyAdded > 0
            ? `設定已保存。${newlyAdded} 個附加郵箱目前為「待驗證」，驗證郵件服務尚未開通，因此暫時不會接收郵件。`
            : "通知偏好已保存。郵件寄送服務尚未開通，目前只保存接收偏好。";

        alert(message);
        closeSettings();
    } catch (error) {
        console.error("保存通知郵箱設定失敗：", error);
        settingsSaveButton.disabled = false;
        settingsDiscardButton.disabled = false;
        const message = error.code === "permission-denied"
            ? "保存被 Firestore 安全規則拒絕。請先合併並發布 README 中的 users 子集合規則。"
            : error.message || "保存失敗，請確認網路連線後再試。";
        setStatus(message, true);
    }
}

function passwordErrorMessage(error) {
    switch (error?.code) {
        case "auth/wrong-password":
        case "auth/invalid-credential":
            return "目前密碼不正確，請重新輸入。";
        case "auth/weak-password":
            return "新密碼強度不足，請使用至少 6 個字元的密碼。";
        case "auth/requires-recent-login":
            return "登入狀態已過期，請重新登入後再修改密碼。";
        case "auth/too-many-requests":
            return "嘗試次數過多，請稍後再試。";
        case "auth/network-request-failed":
            return "網路連線失敗，請檢查網路後再試。";
        case "auth/operation-not-allowed":
            return "此帳號目前不支援 Email／密碼登入方式，無法使用這項修改功能。";
        default:
            return error?.message || "密碼更新失敗，請稍後再試。";
    }
}

async function handlePasswordChange(event) {
    event.preventDefault();

    const user = auth.currentUser;
    const currentPassword = currentPasswordInput.value;
    const newPassword = newPasswordInput.value;
    const confirmPassword = confirmNewPasswordInput.value;

    if (!user) {
        setStatus("登入狀態已失效，請重新登入。", true);
        return;
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
        setStatus("請完整填寫目前密碼、新密碼及再次確認新密碼。", true);
        return;
    }
    if (newPassword.length < 6) {
        setStatus("新密碼至少需要 6 個字元。", true);
        return;
    }
    if (newPassword !== confirmPassword) {
        setStatus("兩次輸入的新密碼不一致。", true);
        return;
    }
    if (currentPassword === newPassword) {
        setStatus("新密碼不可與目前密碼相同。", true);
        return;
    }

    const hasPasswordProvider = user.providerData?.some(provider => provider.providerId === "password");
    if (!hasPasswordProvider || !user.email) {
        setStatus("目前帳號不是 Email／密碼登入方式，無法使用目前密碼重新驗證。", true);
        return;
    }

    const submitButton = document.getElementById("changePasswordButton");
    submitButton.disabled = true;
    setStatus("正在重新驗證帳號並更新密碼……");

    try {
        // 重新驗證時使用 Firebase Authentication 的登入識別信箱。
        // 它可能是系統產生的 username@uschool-login.invalid，不是通知用主郵箱。
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);

        passwordForm.reset();
        setStatus("密碼已成功更新。下次登入請使用新密碼。", false);
        alert("密碼已成功更新！下次登入請使用新密碼。");
    } catch (error) {
        console.error("更新密碼失敗：", error);
        setStatus(passwordErrorMessage(error), true);
    } finally {
        submitButton.disabled = false;
    }
}

function openSettings() {
    settingsModal.classList.remove("hidden");
    settingsModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("account-settings-open");
    setSettingsPage("about");
    clearPasswordFields();
    loadAccountSettings();
    settingsBackButton.focus();
}

function closeSettings() {
    settingsModal.classList.add("hidden");
    settingsModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("account-settings-open");
    clearPasswordFields();
    setStatus("");
    if (settingsButton) settingsButton.focus();
}

if (settingsButton && settingsModal) {
    settingsButton.addEventListener("click", openSettings);
}

sideTabs.forEach(tab => {
    tab.addEventListener("click", () => setSettingsPage(tab.dataset.settingsPage));
});

settingsBackButton.addEventListener("click", closeSettings);
settingsDiscardButton.addEventListener("click", resetUnsavedChanges);
addEmailButton.addEventListener("click", () => {
    const row = createAdditionalEmailRow();
    additionalEmailList.appendChild(row);
    row.querySelector(".as-additional-email-input")?.focus();
});
settingsSaveButton.addEventListener("click", saveEmailPreferences);
passwordForm.addEventListener("submit", handlePasswordChange);

settingsModal.addEventListener("click", event => {
    if (event.target === settingsModal) closeSettings();
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !settingsModal.classList.contains("hidden")) {
        closeSettings();
    }
});

onAuthStateChanged(auth, user => {
    currentUser = user;
    settingsLoaded = false;
    if (user) {
        loadAccountSettings();
    } else {
        currentUserProfile = null;
        savedAdditionalEmails = [];
        setStatus("請先登入有效的學生帳號。", true);
    }
});

console.log("Uschool 帳號設定 Firebase 模組已載入。");

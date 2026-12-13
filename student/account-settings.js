// Uschool 帳號設定 v3
// Firebase 初始化位於 ../login/firebase.js，請勿改成根目錄路徑。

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
    onSnapshot,
    setDoc,
    deleteDoc,
    writeBatch,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

import {
    getFunctions,
    httpsCallable
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-functions.js";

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
const primaryEmailSelect = document.getElementById("primaryEmailSelect");
const emailList = document.getElementById("notificationEmailList");
const emailTemplate = document.getElementById("notificationEmailTemplate");
const addEmailButton = document.getElementById("addNotificationEmail");

const passwordForm = document.getElementById("passwordChangeForm");
const currentPasswordInput = document.getElementById("currentPassword");
const newPasswordInput = document.getElementById("newPassword");
const confirmNewPasswordInput = document.getElementById("confirmNewPassword");

const lineStatus = document.getElementById("lineConnectionStatus");
const lineLinkButton = document.getElementById("createLineLinkCode");
const lineUnlinkButton = document.getElementById("unlinkLineButton");
const lineCodeBox = document.getElementById("lineLinkCodeBox");
const lineLinkCommand = document.getElementById("lineLinkCommand");
const copyLineCommandButton = document.getElementById("copyLineLinkCommand");
const lineTestButton = document.getElementById("sendLineTestNotification");
const lineTestHelp = document.getElementById("lineTestHelp");
const lineNotificationOptions = document.getElementById("lineNotificationOptions");
const deletionButton = document.getElementById("requestAccountDeletion");
const deletionStatus = document.getElementById("accountDeletionStatus");

const notificationTypes = [
    { key: "questionReplies", label: "我的提問收到教師回覆", enabled: true },
    { key: "questionComments", label: "我的提問收到同學留言", enabled: true },
    { key: "directMessages", label: "收到站內訊息（功能開放後生效）", enabled: true },
    { key: "systemAnnouncements", label: "平台公告與重要通知", enabled: true }
];

// 新使用者預設全部接收；已經自行關閉的項目則保留其選擇。
const DEFAULT_CHANNELS = Object.fromEntries(
    notificationTypes.map(type => [type.key, true])
);

const functions = getFunctions(auth.app, "asia-east1");
const createLineLinkCodeCall = httpsCallable(functions, "createLineLinkCode");
const sendLineTestCall = httpsCallable(functions, "sendLineTestNotification");
const unlinkLineCall = httpsCallable(functions, "unlinkLine");

let currentUser = null;
let currentProfile = null;
let savedEmails = [];
let pendingDeleteEmails = new Set();
let selectedPrimaryEmailId = "";
let currentLineLinked = false;
let settingsLoaded = false;
let authLoadVersion = 0;
let unsubscribeLineConnection = null;
let currentPage = "about";

function setStatus(message, isError = false) {
    settingsStatus.textContent = message;
    settingsStatus.classList.toggle("as-status-error", isError);
}

function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
}

function isValidEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getUserRef(uid) {
    return doc(db, "users", uid);
}

function getEmailsCollection(uid) {
    return collection(db, "users", uid, "notificationEmails");
}

function getEmailRef(uid, emailId) {
    return doc(db, "users", uid, "notificationEmails", emailId);
}

function getEmailSettingsRef(uid) {
    return doc(db, "users", uid, "notificationSettings", "email");
}

function getLineSettingsRef(uid) {
    return doc(db, "users", uid, "notificationSettings", "line");
}

function getLineConnectionRef(uid) {
    return doc(db, "users", uid, "notificationChannels", "line");
}

function applyChannels(container, channels = {}) {
    if (!container) return;
    container.querySelectorAll("input[data-notification-type]").forEach(input => {
        const value = channels[input.dataset.notificationType];
        input.checked = value === undefined ? DEFAULT_CHANNELS[input.dataset.notificationType] : Boolean(value);
    });
}

function readChannels(container) {
    const result = { ...DEFAULT_CHANNELS };
    if (!container) return result;
    container.querySelectorAll("input[data-notification-type]").forEach(input => {
        result[input.dataset.notificationType] = Boolean(input.checked);
    });
    return result;
}

function createNotificationOptions(prefix) {
    const wrapper = document.createElement("div");
    wrapper.className = "as-notification-options";

    notificationTypes.forEach(type => {
        const label = document.createElement("label");
        label.className = "as-check-option";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.name = `${prefix}-${type.key}`;
        checkbox.value = type.key;
        checkbox.dataset.notificationType = type.key;
        checkbox.checked = DEFAULT_CHANNELS[type.key];

        const text = document.createElement("span");
        text.textContent = type.label;
        label.append(checkbox, text);
        wrapper.appendChild(label);
    });
    return wrapper;
}

lineNotificationOptions?.appendChild(createNotificationOptions("line"));

function getEmailRows() {
    return [...emailList.querySelectorAll(".as-notification-email-row")];
}

function getRowAddress(row) {
    return normalizeEmail(row.querySelector(".as-email-address-input")?.value);
}

function updatePrimarySelect() {
    const previous = selectedPrimaryEmailId || primaryEmailSelect.value;
    const rows = getEmailRows();
    const seen = new Set();
    primaryEmailSelect.replaceChildren();

    rows.forEach(row => {
        const address = getRowAddress(row);
        if (!address || !isValidEmail(address) || seen.has(address)) return;
        seen.add(address);
        const option = document.createElement("option");
        option.value = address;
        const verified = row.dataset.verificationStatus === "verified";
        option.textContent = `${address}${verified ? "（已驗證）" : "（待驗證）"}`;
        primaryEmailSelect.appendChild(option);
    });

    if (seen.size === 0) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "請先新增至少一個郵箱";
        primaryEmailSelect.appendChild(option);
        selectedPrimaryEmailId = "";
        return;
    }

    selectedPrimaryEmailId = seen.has(previous) ? previous : primaryEmailSelect.options[0].value;
    primaryEmailSelect.value = selectedPrimaryEmailId;
    updatePrimaryBadges();
}

function updatePrimaryBadges() {
    getEmailRows().forEach(row => {
        const address = getRowAddress(row);
        const title = row.querySelector(".as-email-row-title");
        const isPrimary = address && address === primaryEmailSelect.value;
        row.classList.toggle("is-primary-email", Boolean(isPrimary));
        if (title) title.textContent = isPrimary ? "主要郵箱" : "附加郵箱";
    });
}

function createEmailRow(record = null) {
    const row = emailTemplate.content.firstElementChild.cloneNode(true);
    const input = row.querySelector(".as-email-address-input");
    const state = row.querySelector(".as-email-state");
    const removeButton = row.querySelector(".as-remove-email-button");
    const options = row.querySelector(".as-email-notifications-inner");
    const error = row.querySelector(".as-email-error");

    row.dataset.persisted = record ? "true" : "false";
    row.dataset.emailId = record?.id || "";
    row.dataset.verificationStatus = record?.verificationStatus || "pending";
    row.dataset.originalAddress = record?.address || "";

    input.value = record?.address || "";
    input.readOnly = Boolean(record);
    input.placeholder = "name@example.com";
    options.appendChild(createNotificationOptions(`email-${record?.id || Date.now()}`));
    applyChannels(options, record?.channels || DEFAULT_CHANNELS);

    state.textContent = record?.verificationStatus === "verified" ? "已驗證" : "待驗證";
    state.classList.toggle("is-verified", record?.verificationStatus === "verified");
    state.classList.toggle("is-pending", record?.verificationStatus !== "verified");

    if (record) {
        removeButton.textContent = "移除此郵箱";
    } else {
        removeButton.textContent = "移除此新增欄位";
    }

    removeButton.addEventListener("click", () => {
        if (getEmailRows().length <= 1) {
            alert("至少需要保留一個郵箱，不能移除最後一個。請先新增其他郵箱並保存。 ");
            return;
        }
        if (row.dataset.persisted === "true" && row.dataset.emailId) {
            pendingDeleteEmails.add(row.dataset.emailId);
        }
        row.remove();
        updatePrimarySelect();
    });

    input.addEventListener("input", () => {
        error.textContent = "";
        input.setCustomValidity("");
        updatePrimarySelect();
    });

    input.addEventListener("blur", () => validateOneEmailRow(row));

    emailList.appendChild(row);
    return row;
}

function validateOneEmailRow(row) {
    const input = row.querySelector(".as-email-address-input");
    const error = row.querySelector(".as-email-error");
    const address = getRowAddress(row);

    if (!address) {
        error.textContent = "請填寫郵箱地址。";
        input.setCustomValidity("請填寫郵箱地址。");
        return false;
    }
    if (!isValidEmail(address)) {
        error.textContent = "郵箱格式不正確。";
        input.setCustomValidity("郵箱格式不正確。");
        return false;
    }

    const duplicate = getEmailRows().some(other => other !== row && getRowAddress(other) === address);
    if (duplicate) {
        error.textContent = "這個郵箱已經新增過，不能重複。";
        input.setCustomValidity("郵箱不可重複。");
        return false;
    }

    error.textContent = "";
    input.setCustomValidity("");
    return true;
}

function renderEmailRows(records) {
    emailList.replaceChildren();
    records.forEach(record => createEmailRow(record));
    updatePrimarySelect();
}

function setSettingsPage(pageName) {
    currentPage = pageName;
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
        : "管理密碼、主要郵箱、附加郵箱及即時通知。";
    settingsSaveButton.disabled = isAbout || !settingsLoaded;
    settingsDiscardButton.disabled = isAbout || !settingsLoaded;
    setStatus("");
}

function openSettings() {
    settingsModal.classList.remove("hidden");
    settingsModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    setSettingsPage("about");
    loadAccountSettings();
}

function closeSettings() {
    settingsModal.classList.add("hidden");
    settingsModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    clearPasswordFields();
}

function clearPasswordFields() {
    passwordForm.reset();
}

function readLinePreferences() {
    return readChannels(lineNotificationOptions);
}

async function seedLegacyEmailIfNeeded(uid, profile, legacyEmailChannels) {
    const snapshot = await getDocs(getEmailsCollection(uid));
    const records = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
    const legacyAddress = normalizeEmail(profile.email);

    if (legacyAddress && isValidEmail(legacyAddress) && !records.some(item => normalizeEmail(item.address) === legacyAddress)) {
        const emailRef = doc(db, "users", uid, "notificationEmails", legacyAddress);
        await setDoc(emailRef, {
            address: legacyAddress,
            channels: legacyEmailChannels || DEFAULT_CHANNELS,
            verificationStatus: "pending",
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        }, { merge: true });
        const added = await getDoc(emailRef);
        records.push({ id: added.id, ...added.data() });
    }
    return records;
}

async function loadAccountSettings() {
    const user = auth.currentUser;
    const version = ++authLoadVersion;
    settingsLoaded = false;
    settingsSaveButton.disabled = true;
    settingsDiscardButton.disabled = true;

    if (!user) {
        setStatus("請先登入有效的學生帳號。", true);
        return;
    }

    try {
        const profileSnapshot = await getDoc(getUserRef(user.uid));
        if (version !== authLoadVersion) return;
        if (!profileSnapshot.exists()) throw new Error("找不到使用者資料，請重新登入或聯絡管理員。");

        const profile = profileSnapshot.data();
        if (profile.role !== "student" || profile.status !== "active") {
            throw new Error("此帳號沒有學生專區的存取權限。");
        }

        const [emailSettingsSnapshot, lineSettingsSnapshot, lineConnectionSnapshot, deletionSnapshot] = await Promise.all([
            getDoc(getEmailSettingsRef(user.uid)),
            getDoc(getLineSettingsRef(user.uid)),
            getDoc(getLineConnectionRef(user.uid)),
            getDoc(doc(db, "accountDeletionRequests", user.uid))
        ]);
        if (version !== authLoadVersion) return;

        // v2 的主郵箱偏好曾以「全部未勾選」作為預設；首次遷移時改用新規格的全開預設。
        const records = await seedLegacyEmailIfNeeded(user.uid, profile, DEFAULT_CHANNELS);
        if (version !== authLoadVersion) return;

        currentUser = user;
        currentProfile = profile;
        nameInput.value = profile.name || "";
        usernameInput.value = profile.username || "";

        savedEmails = records.map(record => ({
            id: record.id,
            address: normalizeEmail(record.address || record.id),
            channels: { ...DEFAULT_CHANNELS, ...(record.channels || {}) },
            verificationStatus: record.verificationStatus || "pending",
            createdAt: record.createdAt || null
        })).filter(record => record.address && isValidEmail(record.address));

        const configuredPrimary = emailSettingsSnapshot.exists()
            ? emailSettingsSnapshot.data().primaryEmailId
            : "";
        selectedPrimaryEmailId = savedEmails.some(record => record.id === configuredPrimary)
            ? configuredPrimary
            : savedEmails.some(record => record.address === normalizeEmail(profile.email))
                ? savedEmails.find(record => record.address === normalizeEmail(profile.email)).id
                : savedEmails[0]?.id || "";

        pendingDeleteEmails.clear();
        renderEmailRows(savedEmails);
        const primaryRecord = savedEmails.find(record => record.id === selectedPrimaryEmailId);
        if (primaryRecord) primaryEmailSelect.value = primaryRecord.address;
        updatePrimaryBadges();

        applyChannels(lineNotificationOptions, lineSettingsSnapshot.exists()
            ? lineSettingsSnapshot.data().channels || DEFAULT_CHANNELS
            : DEFAULT_CHANNELS);

        currentLineLinked = lineConnectionSnapshot.exists() && Boolean(lineConnectionSnapshot.data().lineUserId);
        updateLineConnectionUI();
        if (unsubscribeLineConnection) unsubscribeLineConnection();
        unsubscribeLineConnection = onSnapshot(getLineConnectionRef(user.uid), snapshot => {
            currentLineLinked = snapshot.exists() && Boolean(snapshot.data().lineUserId);
            updateLineConnectionUI();
        }, error => {
            console.error("監聽 LINE 連結狀態失敗：", error);
        });

        if (deletionSnapshot.exists()) {
            deletionStatus.textContent = "已送出帳號刪除申請，等待管理員處理。";
            deletionButton.disabled = true;
        } else {
            deletionStatus.textContent = "此操作只會送出申請，不會立即刪除帳號。";
            deletionButton.disabled = false;
        }

        settingsLoaded = true;
        settingsSaveButton.disabled = currentPage !== "settings";
        settingsDiscardButton.disabled = currentPage !== "settings";
        setStatus("帳號資料已載入。主要郵箱可自由選擇；尚未驗證的郵箱不會收到 Email。LINE 連結需先完成平台官方帳號設定。");
    } catch (error) {
        console.error("載入帳號設定失敗：", error);
        setStatus(error.message || "無法載入帳號設定，請確認 Firestore 權限。", true);
    }
}

function updateLineConnectionUI() {
    lineStatus.textContent = currentLineLinked ? "已連結 LINE" : "尚未連結 LINE";
    lineStatus.classList.toggle("is-verified", currentLineLinked);
    lineStatus.classList.toggle("is-pending", !currentLineLinked);
    lineUnlinkButton.hidden = !currentLineLinked;
    lineTestButton.disabled = !currentLineLinked;
    lineTestHelp.textContent = currentLineLinked
        ? "已連結，可以傳送測試訊息。"
        : "完成 LINE 連結後即可測試。";
}

function getEmailDrafts() {
    const seen = new Set();
    const drafts = [];
    for (const row of getEmailRows()) {
        const address = getRowAddress(row);
        if (!address || !validateOneEmailRow(row)) return null;
        if (seen.has(address)) {
            setStatus("郵箱不可重複，請先修正。", true);
            return null;
        }
        if (pendingDeleteEmails.has(address)) {
            setStatus("這個郵箱已列入移除清單。若要保留，請按「放棄」重新載入後再操作。", true);
            return null;
        }
        seen.add(address);
        drafts.push({
            address,
            id: row.dataset.emailId || address,
            persisted: row.dataset.persisted === "true",
            channels: readChannels(row.querySelector(".as-email-notifications-inner")),
            verificationStatus: row.dataset.verificationStatus || "pending"
        });
    }
    if (drafts.length === 0) {
        setStatus("至少需要保留一個郵箱。", true);
        return null;
    }
    const selectedPrimary = normalizeEmail(primaryEmailSelect.value);
    if (!selectedPrimary || !seen.has(selectedPrimary)) {
        setStatus("請從下拉選單選擇一個主要郵箱。", true);
        return null;
    }
    return { drafts, selectedPrimary };
}

async function saveSettings() {
    if (!currentUser || !settingsLoaded) {
        setStatus("帳號資料尚未載入完成，請稍後再試。", true);
        return;
    }
    const validated = getEmailDrafts();
    if (!validated) return;

    const { drafts, selectedPrimary } = validated;
    const uid = currentUser.uid;
    const batch = writeBatch(db);

    for (const record of drafts) {
        const emailRef = getEmailRef(uid, record.address);
        if (record.persisted) {
            batch.set(emailRef, {
                address: record.address,
                channels: record.channels,
                updatedAt: serverTimestamp()
            }, { merge: true });
        } else {
            batch.set(emailRef, {
                address: record.address,
                channels: record.channels,
                verificationStatus: "pending",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });
        }
    }

    // 先把主要郵箱指向新地址，再刪除舊地址；Rules 會用 getAfter() 確認主要郵箱已切換。
    batch.set(getEmailSettingsRef(uid), {
        primaryEmailId: selectedPrimary,
        updatedAt: serverTimestamp()
    }, { merge: true });

    batch.set(getLineSettingsRef(uid), {
        channels: readLinePreferences(),
        updatedAt: serverTimestamp()
    }, { merge: true });

    pendingDeleteEmails.forEach(emailId => {
        batch.delete(getEmailRef(uid, emailId));
    });

    settingsSaveButton.disabled = true;
    settingsDiscardButton.disabled = true;
    setStatus("正在保存郵箱與通知偏好……");

    try {
        await batch.commit();
        await loadAccountSettings();
        const pendingCount = drafts.filter(record => record.verificationStatus !== "verified").length;
        closeSettings();
        alert(`設定已保存。\n目前共有 ${drafts.length} 個郵箱，其中 ${pendingCount} 個尚待驗證。\nLINE 通知則需完成官方帳號部署及連結後才能送達。`);
    } catch (error) {
        console.error("保存帳號設定失敗：", error);
        settingsSaveButton.disabled = false;
        settingsDiscardButton.disabled = false;
        setStatus(error.code === "permission-denied"
            ? "Firestore 安全規則拒絕保存。請確認已合併 v3 的 users 子集合規則。"
            : error.message || "保存失敗，請確認網路後再試。", true);
    }
}

function passwordErrorMessage(error) {
    switch (error?.code) {
        case "auth/wrong-password":
        case "auth/invalid-credential": return "目前密碼不正確，請重新輸入。";
        case "auth/weak-password": return "新密碼強度不足，請使用至少 6 個字元。";
        case "auth/requires-recent-login": return "登入狀態已過期，請重新登入後再修改密碼。";
        case "auth/too-many-requests": return "嘗試次數過多，請稍後再試。";
        case "auth/network-request-failed": return "網路連線失敗，請檢查網路後再試。";
        case "auth/operation-not-allowed": return "此帳號目前不支援 Email／密碼登入方式。";
        default: return error?.message || "密碼更新失敗，請稍後再試。";
    }
}

async function handlePasswordChange(event) {
    event.preventDefault();
    const user = auth.currentUser;
    const currentPassword = currentPasswordInput.value;
    const newPassword = newPasswordInput.value;
    const confirmPassword = confirmNewPasswordInput.value;

    if (!user) return setStatus("登入狀態已失效，請重新登入。", true);
    if (!currentPassword || !newPassword || !confirmPassword) return setStatus("請完整填寫三個密碼欄位。", true);
    if (newPassword.length < 6) return setStatus("新密碼至少需要 6 個字元。", true);
    if (newPassword !== confirmPassword) return setStatus("兩次輸入的新密碼不一致。", true);
    if (currentPassword === newPassword) return setStatus("新密碼不可與目前密碼相同。", true);

    const hasPasswordProvider = user.providerData?.some(provider => provider.providerId === "password");
    if (!hasPasswordProvider || !user.email) return setStatus("目前帳號不是 Email／密碼登入方式，無法使用目前密碼重新驗證。", true);

    const button = document.getElementById("changePasswordButton");
    button.disabled = true;
    setStatus("正在重新驗證並更新密碼……");
    try {
        const credential = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newPassword);
        clearPasswordFields();
        setStatus("密碼已成功更新。下次登入請使用新密碼。");
        alert("密碼已成功更新！");
    } catch (error) {
        console.error("更新密碼失敗：", error);
        setStatus(passwordErrorMessage(error), true);
    } finally {
        button.disabled = false;
    }
}

async function createLineLinkCode() {
    lineLinkButton.disabled = true;
    setStatus("正在產生 LINE 連結碼……");
    try {
        const response = await createLineLinkCodeCall({});
        const code = response.data.code;
        lineLinkCommand.textContent = `LINK ${code}`;
        lineCodeBox.classList.remove("hidden");
        setStatus("連結碼已產生，請在 10 分鐘內傳送給 Uschool LINE 官方帳號。");
    } catch (error) {
        console.error("產生 LINE 連結碼失敗：", error);
        setStatus(error.message || "無法產生連結碼。請確認 Cloud Functions 已部署。", true);
    } finally {
        lineLinkButton.disabled = false;
    }
}

async function sendLineTestNotification() {
    lineTestButton.disabled = true;
    setStatus("正在傳送 LINE 測試通知……");
    try {
        await sendLineTestCall({});
        setStatus("測試通知已送交 LINE。請檢查你的 LINE 對話。");
        alert("測試通知已送出，請查看 LINE。");
    } catch (error) {
        console.error("LINE 測試通知失敗：", error);
        setStatus(error.message || "LINE 測試通知失敗，請確認已連結且官方帳號設定完成。", true);
    } finally {
        lineTestButton.disabled = !currentLineLinked;
    }
}

async function unlinkLine() {
    if (!confirm("確定要解除 Uschool 與 LINE 的連結嗎？解除後將不再收到 LINE 通知。")) return;
    lineUnlinkButton.disabled = true;
    try {
        await unlinkLineCall({});
        currentLineLinked = false;
        updateLineConnectionUI();
        setStatus("已解除 LINE 連結。");
    } catch (error) {
        console.error("解除 LINE 連結失敗：", error);
        setStatus(error.message || "解除連結失敗。", true);
    } finally {
        lineUnlinkButton.disabled = false;
    }
}

async function requestAccountDeletion() {
    if (!currentUser || !currentProfile) return setStatus("請先登入。", true);
    const confirmed = confirm("確定要向管理員提出刪除帳號申請嗎？\n\n這不會立即刪除帳號；管理員收到申請後會再協助處理。\n提出後請不要重複送出。 ");
    if (!confirmed) return;

    deletionButton.disabled = true;
    setStatus("正在送出帳號刪除申請……");
    try {
        await setDoc(doc(db, "accountDeletionRequests", currentUser.uid), {
            uid: currentUser.uid,
            username: currentProfile.username || "",
            name: currentProfile.name || "",
            status: "pending",
            requestedAt: serverTimestamp()
        });
        deletionStatus.textContent = "已送出帳號刪除申請，等待管理員處理。";
        setStatus("帳號刪除申請已送出；帳號目前仍可使用。 ");
    } catch (error) {
        console.error("送出刪除申請失敗：", error);
        deletionButton.disabled = false;
        setStatus(error.message || "送出申請失敗，請稍後再試。", true);
    }
}

// ===== 事件綁定 =====
settingsButton?.addEventListener("click", openSettings);
settingsBackButton?.addEventListener("click", closeSettings);
settingsModal?.addEventListener("click", event => {
    if (event.target === settingsModal) closeSettings();
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !settingsModal.classList.contains("hidden")) closeSettings();
});

sideTabs.forEach(tab => tab.addEventListener("click", () => setSettingsPage(tab.dataset.settingsPage)));

addEmailButton?.addEventListener("click", () => {
    createEmailRow();
    updatePrimarySelect();
    setStatus("請填寫新增郵箱。新增地址保存後會標記為待驗證。");
});

primaryEmailSelect?.addEventListener("change", () => {
    selectedPrimaryEmailId = primaryEmailSelect.value;
    updatePrimaryBadges();
});

settingsSaveButton?.addEventListener("click", saveSettings);
settingsDiscardButton?.addEventListener("click", async () => {
    clearPasswordFields();
    pendingDeleteEmails.clear();
    await loadAccountSettings();
    setStatus("已清除尚未保存的修改。");
});
passwordForm?.addEventListener("submit", handlePasswordChange);
lineLinkButton?.addEventListener("click", createLineLinkCode);
lineTestButton?.addEventListener("click", sendLineTestNotification);
lineUnlinkButton?.addEventListener("click", unlinkLine);

document.getElementById("copyLineLinkCommand")?.addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(lineLinkCommand.textContent);
        setStatus("LINE 連結指令已複製。");
    } catch (error) {
        setStatus("無法自動複製，請手動選取連結指令。", true);
    }
});

deletionButton?.addEventListener("click", requestAccountDeletion);

onAuthStateChanged(auth, user => {
    currentUser = user;
    if (unsubscribeLineConnection) {
        unsubscribeLineConnection();
        unsubscribeLineConnection = null;
    }
    if (!user && !settingsModal.classList.contains("hidden")) {
        setStatus("登入狀態已失效，請重新登入。", true);
    }
});

console.log("Uschool 帳號設定 v3 模組已載入。");

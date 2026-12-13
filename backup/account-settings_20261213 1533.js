// ===== Uschool 帳號設定介面（第一階段：純前端 UI） =====
// 本檔只負責介面互動，尚未連接 Firebase / Firestore / Email 驗證。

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

const additionalEmailList = document.getElementById("additionalEmailList");
const addEmailButton = document.getElementById("addNotificationEmail");
const passwordForm = document.getElementById("passwordChangeForm");

const notificationTypes = [
    { value: "question-replies", label: "我的提問收到教師回覆" },
    { value: "question-comments", label: "我的提問收到同學留言" },
    { value: "direct-messages", label: "收到站內訊息（功能規劃中）" },
    { value: "system-announcements", label: "平台公告與重要通知" }
];

const additionalEmailTemplate = document.getElementById("additionalEmailTemplate");
let initialAdditionalEmailCount = 0;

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
        : "管理密碼及接收平台通知的電子郵件。";
    settingsStatus.textContent = "";
}

function openSettings() {
    settingsModal.classList.remove("hidden");
    settingsModal.setAttribute("aria-hidden", "false");
    document.body.classList.add("account-settings-open");
    setSettingsPage("about");
    settingsBackButton.focus();
}

function closeSettings() {
    settingsModal.classList.add("hidden");
    settingsModal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("account-settings-open");
    settingsStatus.textContent = "";
    if (settingsButton) settingsButton.focus();
}

function createNotificationOptions(namePrefix) {
    const wrapper = document.createElement("div");
    wrapper.className = "as-notification-options";

    notificationTypes.forEach(type => {
        const label = document.createElement("label");
        label.className = "as-check-option";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = `${namePrefix}[]`;
        input.value = type.value;
        input.dataset.notificationType = type.value;

        const text = document.createElement("span");
        text.textContent = type.label;
        label.append(input, text);
        wrapper.appendChild(label);
    });

    return wrapper;
}

function createAdditionalEmailRow() {
    const row = additionalEmailTemplate.content.firstElementChild.cloneNode(true);
    const emailInput = row.querySelector(".as-additional-email-input");
    const removeButton = row.querySelector(".as-remove-email");
    const duplicateMessage = row.querySelector(".as-email-error");
    const emailId = `additional-${crypto.randomUUID()}`;

    emailInput.name = `${emailId}-address`;
    row.querySelector(".as-email-notifications-inner").appendChild(
        createNotificationOptions(emailId)
    );

    removeButton.addEventListener("click", () => row.remove());

    emailInput.addEventListener("blur", () => {
        const value = emailInput.value.trim().toLocaleLowerCase();
        if (!value) {
            duplicateMessage.textContent = "";
            emailInput.setCustomValidity("");
            return;
        }

        const primaryEmail = document.getElementById("primaryNotificationEmail")?.value.trim().toLocaleLowerCase();
        const duplicatesPrimary = primaryEmail && primaryEmail !== "登入後載入" && primaryEmail === value;
        const duplicates = [...additionalEmailList.querySelectorAll(".as-additional-email-input")]
            .filter(input => input !== emailInput)
            .some(input => input.value.trim().toLocaleLowerCase() === value);

        if (duplicates || duplicatesPrimary) {
            duplicateMessage.textContent = "這個郵箱已經是主要郵箱或已新增過。";
            emailInput.setCustomValidity("郵箱不可重複。");
        } else {
            duplicateMessage.textContent = "";
            emailInput.setCustomValidity("");
        }
    });

    return row;
}

function resetUnsavedChanges() {
    passwordForm.reset();
    additionalEmailList.replaceChildren();
    for (let i = 0; i < initialAdditionalEmailCount; i++) {
        additionalEmailList.appendChild(createAdditionalEmailRow());
    }

    // 本階段沒有載入已保存的通知偏好；取消會清除本次暫存的勾選。
    document.querySelectorAll(".as-primary-notifications input, .as-additional-email-list input[type='checkbox']")
        .forEach(input => { input.checked = false; });

    settingsStatus.textContent = "已清除本次尚未保存的修改。";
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
    additionalEmailList.appendChild(createAdditionalEmailRow());
    const newestInput = additionalEmailList.lastElementChild?.querySelector(".as-additional-email-input");
    newestInput?.focus();
});

settingsSaveButton.addEventListener("click", () => {
    const currentPassword = document.getElementById("currentPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmNewPassword = document.getElementById("confirmNewPassword").value;
    const hasPasswordInput = Boolean(currentPassword || newPassword || confirmNewPassword);

    if (hasPasswordInput) {
        if (!currentPassword || !newPassword || !confirmNewPassword) {
            settingsStatus.textContent = "修改密碼時，請完整填寫目前密碼、新密碼及再次確認新密碼。";
            return;
        }
        if (newPassword !== confirmNewPassword) {
            settingsStatus.textContent = "兩次輸入的新密碼不一致，請重新確認。";
            return;
        }
        if (newPassword.length < 6) {
            settingsStatus.textContent = "新密碼長度至少需要 6 個字元。";
            return;
        }
    }

    const emailInputs = [...additionalEmailList.querySelectorAll(".as-additional-email-input")];

    for (const input of emailInputs) {
        if (input.value.trim() && !input.checkValidity()) {
            input.reportValidity();
            return;
        }
    }

    const values = emailInputs.map(input => input.value.trim().toLocaleLowerCase()).filter(Boolean);
    if (new Set(values).size !== values.length) {
        settingsStatus.textContent = "附加郵箱不可重複，請先修正。";
        return;
    }

    settingsStatus.textContent = "介面已完成；Firebase 儲存、密碼更新、郵箱驗證與通知偏好尚未串接，因此目前不會真正保存。";
});

passwordForm.addEventListener("submit", event => {
    event.preventDefault();
    settingsStatus.textContent = "密碼修改介面已準備好，下一階段會接上 Firebase Authentication 的重新驗證與更新流程。";
});

// 點擊模態視窗背景或按下 Esc 鍵時關閉設定介面
// settingsModal.addEventListener("click", event => {
//     if (event.target === settingsModal) closeSettings();
// });

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !settingsModal.classList.contains("hidden")) {
        closeSettings();
    }
});

console.log("Uschool 帳號設定介面已載入（UI prototype）。");



//html的備份:
// <!-- ===== 帳號設定彈窗（第一階段：介面） ===== -->
//     <div class="account-settings-overlay hidden" id="accountSettingsModal" aria-hidden="true">
//         <div class="as-dialog" role="dialog" aria-modal="true" aria-labelledby="accountSettingsPageTitle">
//             <aside class="as-sidebar" aria-label="帳號設定導覽">
//                 <button type="button" class="as-back-button" id="accountSettingsBack">⏪ 返回</button>
//                 <button type="button" class="as-side-tab active" data-settings-page="about">關於我</button>
//                 <button type="button" class="as-side-tab" data-settings-page="settings">設置</button>
//             </aside>

//             <div class="as-main">
//                 <header class="as-main-header">
//                     <h2 id="accountSettingsPageTitle">關於我</h2>
//                     <p id="accountSettingsPageDescription">查看目前的帳號等級與平台積分。</p>
//                 </header>

//                 <section class="as-content" id="accountAboutPanel">
//                     <div class="as-level-card">
//                         <div class="as-level-top">
//                             <span class="as-eyebrow">目前等級</span>
//                             <strong class="as-level-value">尚未啟用</strong>
//                         </div>
//                         <div class="as-progress-track" role="progressbar" aria-label="等級進度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
//                             <div class="as-progress-fill"></div>
//                         </div>
//                         <p class="as-progress-caption">積分與等級系統尚未串接，暫不顯示進度。</p>
//                         <p class="as-points-line">目前積分：<strong>--</strong> / 505000</p>
//                     </div>

//                     <h3 class="as-section-title">平台計分方式（規劃中）</h3>
//                     <div class="as-score-list">
//                         <div class="as-score-row"><span>提出問題</span><span>每次 +100 分</span></div>
//                         <div class="as-score-row"><span>發表留言</span><span>每次 +50 分</span></div>
//                         <div class="as-score-row"><span>好問題／附議貢獻</span><span>依正式計分規則計算</span></div>
//                         <div class="as-score-row"><span>等級上限</span><span>L100（505000 分）</span></div>
//                     </div>
//                     <p class="as-note">以上為工作書中的規劃。積分功能正式啟用前，這裡不會顯示或保存任何虛構分數。</p>
//                 </section>

//                 <section class="as-content hidden" id="accountPreferencesPanel">
//                     <div class="as-settings-card">
//                         <h3>帳號識別資料</h3>
//                         <p class="as-card-description">為避免身份混淆及既有登入資料不同步，目前姓名與登入帳號暫不開放自行修改。</p>
//                         <div class="as-readonly-grid">
//                             <div class="as-field">
//                                 <label for="settingsDisplayName">姓名</label>
//                                 <input id="settingsDisplayName" type="text" value="登入後載入" readonly>
//                             </div>
//                             <div class="as-field">
//                                 <label for="settingsUsername">登入帳號</label>
//                                 <input id="settingsUsername" type="text" value="登入後載入" readonly>
//                             </div>
//                         </div>
//                     </div>

//                     <div class="as-settings-card">
//                         <h3>修改密碼</h3>
//                         <p class="as-card-description">正式串接後會透過 Firebase Authentication 安全更新密碼，不會將密碼存入 Firestore。</p>
//                         <form id="passwordChangeForm" autocomplete="off">
//                             <div class="as-password-grid">
//                                 <div class="as-field">
//                                     <label for="currentPassword">目前密碼</label>
//                                     <input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" placeholder="輸入目前密碼">
//                                 </div>
//                                 <div class="as-field">
//                                     <label for="newPassword">新密碼</label>
//                                     <input id="newPassword" name="newPassword" type="password" autocomplete="new-password" placeholder="輸入新密碼">
//                                 </div>
//                                 <div class="as-field">
//                                     <label for="confirmNewPassword">再次輸入新密碼</label>
//                                     <input id="confirmNewPassword" name="confirmNewPassword" type="password" autocomplete="new-password" placeholder="再次確認新密碼">
//                                 </div>
//                             </div>
//                             <p class="as-password-hint">密碼修改功能將在下一階段接上帳號重新驗證及更新流程。</p>
//                         </form>
//                     </div>

//                     <div class="as-settings-card">
//                         <h3>通知郵箱</h3>
//                         <p class="as-card-description">保留一個主要郵箱作為基本聯絡地址；可額外新增其他郵箱，並分別選擇要接收的通知類型。</p>

//                         <div class="as-email-card as-primary-email-card">
//                             <div class="as-email-card-header">
//                                 <strong>主要郵箱</strong>
//                                 <span class="as-email-badge">主要／不可移除</span>
//                             </div>
//                             <div class="as-field">
//                                 <label for="primaryNotificationEmail">註冊時提供的主要郵箱</label>
//                                 <input id="primaryNotificationEmail" type="email" value="登入後載入" readonly>
//                             </div>
//                             <div class="as-email-notifications as-primary-notifications">
//                                 <p>此郵箱接收的通知</p>
//                                 <div class="as-notification-options">
//                                     <label class="as-check-option"><input type="checkbox" value="question-replies"><span>我的提問收到教師回覆</span></label>
//                                     <label class="as-check-option"><input type="checkbox" value="question-comments"><span>我的提問收到同學留言</span></label>
//                                     <label class="as-check-option"><input type="checkbox" value="direct-messages"><span>收到站內訊息（功能規劃中）</span></label>
//                                     <label class="as-check-option"><input type="checkbox" value="system-announcements"><span>平台公告與重要通知</span></label>
//                                 </div>
//                             </div>
//                         </div>

//                         <div id="additionalEmailList" class="as-additional-email-list"></div>
//                         <div class="as-email-actions">
//                             <button type="button" class="as-add-email-button" id="addNotificationEmail">＋ 新增附加郵箱</button>
//                             <span class="as-email-badge">附加郵箱需完成驗證</span>
//                         </div>
//                         <p class="as-verify-note">新增郵箱後，正式功能會先寄送驗證信；尚未驗證的地址不會接收正式通知。每個郵箱可以有不同的通知偏好。</p>
//                     </div>
//                 </section>

//                 <template id="additionalEmailTemplate">
//                     <div class="as-email-card as-additional-email-row">
//                         <div class="as-email-card-header">
//                             <strong>附加郵箱</strong>
//                             <button type="button" class="as-remove-email">移除此郵箱</button>
//                         </div>
//                         <div class="as-field">
//                             <label>附加郵箱地址</label>
//                             <input class="as-additional-email-input" type="email" placeholder="name@example.com">
//                             <span class="as-email-error" aria-live="polite"></span>
//                         </div>
//                         <div class="as-email-notifications">
//                             <p>此郵箱接收的通知</p>
//                             <div class="as-email-notifications-inner"></div>
//                         </div>
//                     </div>
//                 </template>

//                 <footer class="as-footer">
//                     <p class="as-status" id="accountSettingsStatus" aria-live="polite">目前為介面預覽，尚未連接資料庫。</p>
//                     <div class="as-footer-actions">
//                         <button type="button" class="as-discard-button" id="accountSettingsDiscard">放棄</button>
//                         <button type="button" class="as-save-button" id="accountSettingsSave">保存</button>
//                     </div>
//                 </footer>
//             </div>
//         </div>
//     </div>


// <!-- ===== 帳號設定彈窗（第二階段：Firebase Authentication + Firestore） ===== -->
//     <div class="account-settings-overlay hidden" id="accountSettingsModal" aria-hidden="true">
//         <div class="as-dialog" role="dialog" aria-modal="true" aria-labelledby="accountSettingsPageTitle">
//             <aside class="as-sidebar" aria-label="帳號設定導覽">
//                 <button type="button" class="as-back-button" id="accountSettingsBack">⏪ 返回</button>
//                 <button type="button" class="as-side-tab active" data-settings-page="about">關於我</button>
//                 <button type="button" class="as-side-tab" data-settings-page="settings">設置</button>
//             </aside>

//             <div class="as-main">
//                 <header class="as-main-header">
//                     <h2 id="accountSettingsPageTitle">關於我</h2>
//                     <p id="accountSettingsPageDescription">查看目前的帳號等級與平台積分。</p>
//                 </header>

//                 <section class="as-content" id="accountAboutPanel">
//                     <div class="as-level-card">
//                         <div class="as-level-top">
//                             <span class="as-eyebrow">目前等級</span>
//                             <strong class="as-level-value">尚未啟用</strong>
//                         </div>
//                         <div class="as-progress-track" role="progressbar" aria-label="等級進度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
//                             <div class="as-progress-fill"></div>
//                         </div>
//                         <p class="as-progress-caption">積分與等級系統尚未串接，暫不顯示進度。</p>
//                         <p class="as-points-line">目前積分：<strong>--</strong> / 505000</p>
//                     </div>

//                     <h3 class="as-section-title">平台計分方式（規劃中）</h3>
//                     <div class="as-score-list">
//                         <div class="as-score-row"><span>提出問題</span><span>每次 +100 分</span></div>
//                         <div class="as-score-row"><span>發表留言</span><span>每次 +50 分</span></div>
//                         <div class="as-score-row"><span>好問題／附議貢獻</span><span>依正式計分規則計算</span></div>
//                         <div class="as-score-row"><span>等級上限</span><span>L100（505000 分）</span></div>
//                     </div>
//                     <p class="as-note">以上為工作書中的規劃。積分功能正式啟用前，這裡不會顯示或保存任何虛構分數。</p>
//                 </section>

//                 <section class="as-content hidden" id="accountPreferencesPanel">
//                     <div class="as-settings-card">
//                         <h3>帳號識別資料</h3>
//                         <p class="as-card-description">為避免身份混淆及既有登入資料不同步，目前姓名與登入帳號暫不開放自行修改。</p>
//                         <div class="as-readonly-grid">
//                             <div class="as-field">
//                                 <label for="settingsDisplayName">姓名</label>
//                                 <input id="settingsDisplayName" type="text" value="登入後載入" readonly>
//                             </div>
//                             <div class="as-field">
//                                 <label for="settingsUsername">登入帳號</label>
//                                 <input id="settingsUsername" type="text" value="登入後載入" readonly>
//                             </div>
//                         </div>
//                     </div>

//                     <div class="as-settings-card">
//                         <h3>修改密碼</h3>
//                         <p class="as-card-description">使用目前密碼重新驗證身分後更新密碼。密碼只交給 Firebase Authentication 處理，不會儲存在 Firestore。</p>
//                         <form id="passwordChangeForm" autocomplete="off">
//                             <div class="as-password-grid">
//                                 <div class="as-field">
//                                     <label for="currentPassword">目前密碼</label>
//                                     <input id="currentPassword" name="currentPassword" type="password" autocomplete="current-password" placeholder="輸入目前密碼">
//                                 </div>
//                                 <div class="as-field">
//                                     <label for="newPassword">新密碼</label>
//                                     <input id="newPassword" name="newPassword" type="password" autocomplete="new-password" placeholder="輸入新密碼">
//                                 </div>
//                                 <div class="as-field">
//                                     <label for="confirmNewPassword">再次輸入新密碼</label>
//                                     <input id="confirmNewPassword" name="confirmNewPassword" type="password" autocomplete="new-password" placeholder="再次確認新密碼">
//                                 </div>
//                             </div>
//                             <button type="submit" class="as-password-submit" id="changePasswordButton">更新密碼</button>
//                             <p class="as-password-hint">更新密碼會立即生效；下次登入請使用新密碼。若忘記目前密碼，請先使用登入頁的密碼重設流程。</p>
//                         </form>
//                     </div>

//                     <div class="as-settings-card">
//                         <h3>通知郵箱</h3>
//                         <p class="as-card-description">主要郵箱沿用註冊時提供的聯絡地址，不會改動 Firebase 登入識別；可新增附加郵箱，並分別選擇通知類型。</p>

//                         <div class="as-email-card as-primary-email-card">
//                             <div class="as-email-card-header">
//                                 <strong>主要郵箱</strong>
//                                 <span class="as-email-badge">主要／不可移除</span>
//                             </div>
//                             <div class="as-field">
//                                 <label for="primaryNotificationEmail">註冊時提供的主要郵箱</label>
//                                 <input id="primaryNotificationEmail" type="email" value="登入後載入" readonly>
//                             </div>
//                             <div class="as-email-notifications as-primary-notifications">
//                                 <p>此郵箱接收的通知</p>
//                                 <div class="as-notification-options">
//                                     <label class="as-check-option"><input type="checkbox" value="questionReplies" data-notification-type="questionReplies"><span>我的提問收到教師回覆</span></label>
//                                     <label class="as-check-option"><input type="checkbox" value="questionComments" data-notification-type="questionComments"><span>我的提問收到同學留言</span></label>
//                                     <label class="as-check-option"><input type="checkbox" value="directMessages" data-notification-type="directMessages" disabled><span>收到站內訊息（功能規劃中）</span></label>
//                                     <label class="as-check-option"><input type="checkbox" value="systemAnnouncements" data-notification-type="systemAnnouncements"><span>平台公告與重要通知</span></label>
//                                 </div>
//                             </div>
//                         </div>

//                         <div id="additionalEmailList" class="as-additional-email-list"></div>
//                         <div class="as-email-actions">
//                             <button type="button" class="as-add-email-button" id="addNotificationEmail">＋ 新增附加郵箱</button>
//                             <span class="as-email-badge">附加郵箱需完成驗證</span>
//                         </div>
//                         <p class="as-verify-note">新增郵箱會先保存為「待驗證」。目前尚未接上郵件寄送與驗證服務，因此待驗證地址不會接收郵件通知；稍後完成平台寄件服務後再開放驗證。</p>
//                     </div>
//                 </section>

//                 <template id="additionalEmailTemplate">
//                     <div class="as-email-card as-additional-email-row">
//                         <div class="as-email-card-header">
//                             <strong>附加郵箱</strong>
//                             <button type="button" class="as-remove-email">移除此郵箱</button>
//                         </div>
//                         <div class="as-field">
//                             <label>附加郵箱地址</label>
//                             <input class="as-additional-email-input" type="email" placeholder="name@example.com">
//                             <span class="as-email-error" aria-live="polite"></span>
//                         </div>
//                         <div class="as-email-notifications">
//                             <p>此郵箱接收的通知</p>
//                             <div class="as-email-notifications-inner"></div>
//                         </div>
//                     </div>
//                 </template>

//                 <footer class="as-footer">
//                     <p class="as-status" id="accountSettingsStatus" aria-live="polite">正在載入帳號設定……</p>
//                     <div class="as-footer-actions">
//                         <button type="button" class="as-discard-button" id="accountSettingsDiscard">放棄</button>
//                         <button type="button" class="as-save-button" id="accountSettingsSave">保存</button>
//                     </div>
//                 </footer>
//             </div>
//         </div>
//     </div>
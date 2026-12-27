// import { doc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

const navItems = document.querySelectorAll(".nav-item");
const contentSections = document.querySelectorAll(".content-section");

// const accountMailStatusDot = document.getElementById("accountMailStatusDot");
// const accountMailQuotaText = document.getElementById("accountMailQuotaText");

// const stopMailQuotaStatus = onSnapshot(
//     doc(db, "systemSettings", "emailRegistrationQuota"),
//     (snapshot) => {
//         if (!snapshot.exists()) {
//             accountMailQuotaText.textContent = "目前無法取得額度狀態";
//             accountMailStatusDot.classList.add("is-exhausted");
//             return;
//         }
//         const data = snapshot.data();
//         const remaining = Number(data.mailQuotaRemaining ?? 0);
//         const exhausted = data.quotaStatus === "exhausted" || remaining <= 0;
//         accountMailStatusDot.classList.toggle("is-exhausted", exhausted);
//         accountMailQuotaText.textContent = exhausted
//             ? `恢復倒數：${formatQuotaCountdown(data.quotaResumeAt)}`
//             : `剩餘寄件額度：${remaining} 位`;
//     },
//     (error) => {
//         console.error("讀取郵件額度狀態失敗：", error);
//         accountMailQuotaText.textContent = "目前無法取得額度狀態";
//         accountMailStatusDot.classList.add("is-exhausted");
//     }
// );
// //更新額度狀態
// accountMailQuotatext.textContent = stopMailQuotaStatus;

// 導覽列：切換頁面；尚未開放的入口只顯示提示。
navItems.forEach((item) => {
    item.addEventListener("click", () => {
        const lockedType = item.dataset.locked;
        if (lockedType) {
            const message = lockedType === "repair"
                ? "設備報修功能正在規劃中，敬請期待。"
                : "我的老師功能將於教師資料庫建立後開放。";
            alert(message);
            return;
        }

        const targetId = item.dataset.section;
        const targetSection = document.getElementById(targetId);
        if (!targetSection) return;

        navItems.forEach((nav) => nav.classList.remove("active"));
        item.classList.add("active");
        contentSections.forEach((section) => section.classList.add("hidden"));
        targetSection.classList.remove("hidden");
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
});

const subjectSelect = document.getElementById("subject");
const contentInput = document.getElementById("questionContent");
const charCount = document.getElementById("charCount");
const attachmentInput = document.getElementById("attachments");
const attachmentSummary = document.getElementById("attachmentSummary");
const questionForm = document.getElementById("questionForm");

// ===== 日期與可配合時間 =====

const deadlineInput = document.getElementById("deadline");

const openAvailabilityButton =
    document.getElementById("openAvailabilityModal");

const availabilityModal =
    document.getElementById("availabilityModal");

const availabilityRows =
    document.getElementById("availabilityRows");

const availabilitySummary =
    document.getElementById("availabilitySummary");

const cancelAvailability =
    document.getElementById("cancelAvailability");

const confirmAvailability =
    document.getElementById("confirmAvailability");

let selectedTimeSlots = [];

// 今天的日期
const today = new Date();

const todayString = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0")
].join("-");

deadlineInput.min = todayString;


// 產生五組日期與時間欄位
function renderAvailabilityRows(slots = []) {

    availabilityRows.replaceChildren();

    for (let i = 0; i < 5; i++) {

        const tr = document.createElement("tr");

        // 左側：時間 1～5
        const labelCell = document.createElement("td");
        labelCell.textContent = `時間 ${i + 1}：`;

        // 中間：日期
        const dateCell = document.createElement("td");

        const dateInput = document.createElement("input");
        dateInput.type = "date";
        dateInput.id = `slotDate${i + 1}`;
        dateInput.min = todayString;
        dateInput.max = deadlineInput.value; //設置日期選擇器的最大值為回覆期限
        dateInput.value = slots[i]?.date || "";

        dateCell.appendChild(dateInput);

        // 右側：時間
        const timeCell = document.createElement("td");

        const timeInput = document.createElement("input");
        timeInput.type = "time";
        timeInput.id = `slotTime${i + 1}`;
        timeInput.value = slots[i]?.time || "";

        timeCell.appendChild(timeInput);

        tr.append(labelCell, dateCell, timeCell);

        availabilityRows.appendChild(tr);
    }
}


// 更新按鈕下方的文字
function updateAvailabilitySummary() {

    if (selectedTimeSlots.length === 0) {

        openAvailabilityButton.textContent =
            "📅 選擇可配合時間";

        availabilitySummary.textContent =
            "尚未設定可配合時間。";

        return;
    }

    openAvailabilityButton.textContent =
        `📅 修改可配合時間（${selectedTimeSlots.length}/5）`;

    availabilitySummary.textContent =
        selectedTimeSlots.map((slot, index) =>
            `時間 ${index + 1}：${slot.date} ${slot.time}`
        ).join("　｜　");
}


// 關閉彈窗
function closeAvailabilityModal() {

    availabilityModal.classList.add("hidden");

    document.body.classList.remove("modal-open");
}


// 取消：清除所有已選擇的時間
function cancelAvailabilitySelection() {

    selectedTimeSlots = [];

    updateAvailabilitySummary();

    renderAvailabilityRows();

    closeAvailabilityModal();
}


// 開啟彈窗
openAvailabilityButton.addEventListener("click", () => {

    if (!deadlineInput.value) {

        alert("請先設定希望回覆期限，再選擇可配合時間。");

        deadlineInput.focus();

        return;
    }

    renderAvailabilityRows(selectedTimeSlots);

    availabilityModal.classList.remove("hidden");

    document.body.classList.add("modal-open");
});


// 取消按鈕
cancelAvailability.addEventListener("click", () => {

    cancelAvailabilitySelection();

});


// 確定按鈕
confirmAvailability.addEventListener("click", () => {

    const newSlots = [];

    for (let i = 0; i < 5; i++) {

        const date = document.getElementById(`slotDate${i + 1}`).value;

        const time = document.getElementById(`slotTime${i + 1}`).value;

        // 日期和時間必須同時填寫
        if (Boolean(date) !== Boolean(time)) {

            alert(`時間 ${i + 1} 請同時填寫日期與時間。`);

            return;
        }

        if (!date) continue;

        // 不得選擇今天以前的日期
        if (date < todayString) {

            alert("請選擇今天或之後的日期！");

            return;
        }

        // 不得超過希望回覆期限
        if (date > deadlineInput.value) {

            selectedTimeSlots = [];

            updateAvailabilitySummary();

            renderAvailabilityRows();

            closeAvailabilityModal();

            alert(`請選擇回復期限之前的日期(${deadlineInput.value})！`);

            return;
        }

        newSlots.push({
            date: date,
            time: time
        });
    }

    if (newSlots.length === 0) {

        alert("請至少選擇一組可配合的日期與時間。");

        return;
    }

    selectedTimeSlots = newSlots;

    updateAvailabilitySummary();

    closeAvailabilityModal();

});


// 如果使用者修改回覆期限，原本超出期限的時段全部清除
deadlineInput.addEventListener("change", () => {

    const hasInvalidSlot = selectedTimeSlots.some(
        slot => slot.date > deadlineInput.value
    );

    if (hasInvalidSlot) {

        selectedTimeSlots = [];

        updateAvailabilitySummary();

        renderAvailabilityRows();

        alert(`請選擇回復期限之前的日期(${deadlineInput.value})！`);
    }
});


// 點擊遮罩空白處也視為取消
// availabilityModal.addEventListener("click", (event) => {

//     if (event.target === availabilityModal) {
//         cancelAvailabilitySelection();
//     }

// });


// 按下 Escape 也可以取消
document.addEventListener("keydown", (event) => {

    if (
        event.key === "Escape" &&
        !availabilityModal.classList.contains("hidden")
    ) {
        cancelAvailabilitySelection();
    }

});


// 初始化
renderAvailabilityRows();
updateAvailabilitySummary();


// ===== 舊版日期與可配合時間 =====
// const deadlineInput = document.getElementById("deadline");
// const preferredDateInput = document.getElementById("preferredDate");

// // 日期不得早於今天。
// const today = new Date();
// const todayString = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
// deadlineInput.min = todayString;
// preferredDateInput.min = todayString;

// deadlineInput.addEventListener("change", () => {
//     preferredDateInput.max = deadlineInput.value || "";
//     if (deadlineInput.value && preferredDateInput.value && preferredDateInput.value > deadlineInput.value) {
//         preferredDateInput.value = "";
//     }
// });

// 特殊科目提示：維持使用 alert，避免表單增加過多說明文字。
subjectSelect.addEventListener("change", () => {
    switch (subjectSelect.value) {
        case "校定必修":
            alert("請在下方的問題說明中，清楚寫出是哪一門校定必修課程（例如課程名稱），方便通知相關教師。");
            break;
        case "其他":
            alert("請在問題說明中清楚寫出所屬領域或科目。此類提問後續會通知管理員及相關教職員，評估是否新增選項。");
            break;
        case "設備故障報修":
            alert("設備故障報修未來預計獨立成為平台主功能；目前先保留此分類，正式報修流程尚未開放。");
            break;
    }
});

// 問題說明字數統計。
contentInput.addEventListener("input", () => {
    charCount.textContent = `${contentInput.value.length} / 10000`;
});

const publicConsent = document.getElementById("publicConsent");
const anonymousOption = document.getElementById("anonymousOption");
const anonymousConsent = document.getElementById("anonymousConsent");

publicConsent.addEventListener("change", () => {
    anonymousOption.style.display =
        publicConsent.checked ? "flex" : "none";

    if (!publicConsent.checked) {
        anonymousConsent.checked = false;
    }
});

// 附件前端檢查。這只檢查使用者選取的檔案，尚未上傳至雲端。
// const MAX_FILES = 5;
// const WARN_BYTES = 10 * 1024 * 1024;
// const MAX_BYTES = 100 * 1024 * 1024;
// const allowedExtensions = new Set([
//     "jpg", "jpeg", "png", "gif", "webp", "pdf", "doc", "docx", "txt",
//     "ppt", "pptx", "xls", "xlsx", "csv", "py", "c", "cpp", "js", "html", "css", "java", "zip"
// ]);

// function formatBytes(bytes) {
//     if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
//     return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
// }

// function inspectAttachments() {
//     const files = Array.from(attachmentInput.files || []);
//     const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
//     attachmentSummary.className = "attachment-summary";

//     if (files.length === 0) {
//         attachmentSummary.textContent = "尚未選擇附件。";
//         return { valid: true, totalBytes };
//     }

//     const unsupported = files.filter((file) => {
//         const extension = file.name.includes(".") ? file.name.split(".").pop().toLowerCase() : "";
//         return !allowedExtensions.has(extension);
//     });

//     if (files.length > MAX_FILES) {
//         attachmentSummary.classList.add("error");
//         attachmentSummary.textContent = `目前選擇 ${files.length} 個檔案，最多只能選擇 ${MAX_FILES} 個。`;
//         return { valid: false, totalBytes };
//     }
//     if (unsupported.length > 0) {
//         attachmentSummary.classList.add("error");
//         attachmentSummary.textContent = `以下檔案格式目前不支援：${unsupported.map((file) => file.name).join("、")}`;
//         return { valid: false, totalBytes };
//     }
//     if (totalBytes > MAX_BYTES) {
//         attachmentSummary.classList.add("error");
//         attachmentSummary.textContent = `附件合計 ${formatBytes(totalBytes)}，已超過 100 MB 上限，請移除部分檔案。`;
//         return { valid: false, totalBytes };
//     }
//     if (totalBytes > WARN_BYTES) {
//         attachmentSummary.classList.add("warning");
//         attachmentSummary.textContent = `已選擇 ${files.length} 個檔案，合計 ${formatBytes(totalBytes)}。提醒：附件總容量已超過 10 MB。`;
//     } else {
//         attachmentSummary.textContent = `已選擇 ${files.length} 個檔案，合計 ${formatBytes(totalBytes)}。`;
//     }
//     return { valid: true, totalBytes };
// }

// attachmentInput.addEventListener("change", inspectAttachments);

//更新：以上為舊版
// ===== 附件管理 =====

const MAX_FILES = 5;
const WARN_BYTES = 10 * 1024 * 1024;
const MAX_BYTES = 100 * 1024 * 1024;

const allowedExtensions = new Set([
    "jpg", "jpeg", "png", "gif", "webp",
    "pdf", "doc", "docx", "txt",
    "ppt", "pptx", "xls", "xlsx", "csv",
    "py", "c", "cpp", "js", "html", "css", "java",
    "zip"
]);

const attachmentTableWrap = document.getElementById("attachmentTableWrap");
const attachmentList = document.getElementById("attachmentList");

// 用陣列管理目前選取的附件
let selectedAttachments = [];
// 提供給 Firestore 模組讀取表單附加資料。
window.getSelectedTimeSlots = () =>
    selectedTimeSlots.map(slot => ({ ...slot }));

window.getSelectedAttachmentCount = () =>
    selectedAttachments.length;

function formatBytes(bytes) {
    if (bytes < 1024 * 1024) {
        return `${(bytes / 1024).toFixed(1)} KB`;
    }

    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// 檢查附件是否合法
function validateAttachmentFiles(files) {
    const totalBytes = files.reduce(
        (sum, file) => sum + file.size,
        0
    );

    if (files.length > MAX_FILES) {
        return {
            valid: false,
            message: `最多只能選擇 ${MAX_FILES} 個檔案。`
        };
    }

    const unsupported = files.filter(file => {
        const extension = file.name.includes(".")
            ? file.name.split(".").pop().toLowerCase()
            : "";

        return !allowedExtensions.has(extension);
    });

    if (unsupported.length > 0) {
        return {
            valid: false,
            message: `不支援的檔案格式：${unsupported.map(file => file.name).join("、")}`
        };
    }

    if (totalBytes > MAX_BYTES) {
        return {
            valid: false,
            message: `附件合計 ${formatBytes(totalBytes)}，已超過 100 MB 上限。`
        };
    }

    return {
        valid: true,
        totalBytes
    };
}

// 更新附件清單與容量提示
function renderAttachmentUI(errorMessage = "") {

    attachmentList.replaceChildren();

    attachmentTableWrap.classList.toggle(
        "hidden",
        selectedAttachments.length === 0
    );

    selectedAttachments.forEach((file, index) => {

        const tr = document.createElement("tr");

        // 檔案名稱
        const nameCell = document.createElement("td");

        const nameSpan = document.createElement("span");
        nameSpan.className = "attachment-name";
        nameSpan.textContent = file.name;

        const sizeSpan = document.createElement("span");
        sizeSpan.className = "attachment-size";
        sizeSpan.textContent = `(${formatBytes(file.size)})`;

        nameCell.append(nameSpan, sizeSpan);

        // 刪除按鈕
        const actionCell = document.createElement("td");
        actionCell.className = "attachment-action-cell";

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.className = "attachment-remove";
        removeButton.textContent = "❌";
        removeButton.title = "移除此附件";
        removeButton.setAttribute("aria-label", `移除 ${file.name}`);

        removeButton.addEventListener("click", () => {

            selectedAttachments.splice(index, 1);

            renderAttachmentUI();
        });

        actionCell.appendChild(removeButton);

        tr.append(nameCell, actionCell);
        attachmentList.appendChild(tr);
    });

    // 容量與錯誤提示
    attachmentSummary.className = "attachment-summary";

    if (errorMessage) {
        attachmentSummary.classList.add("error");
        attachmentSummary.textContent = errorMessage;
        return;
    }

    if (selectedAttachments.length === 0) {
        attachmentSummary.textContent = "尚未選擇附件。";
        return;
    }

    const totalBytes = selectedAttachments.reduce(
        (sum, file) => sum + file.size,
        0
    );

    if (totalBytes > WARN_BYTES) {
        attachmentSummary.classList.add("warning");
        attachmentSummary.textContent =
            `已選擇 ${selectedAttachments.length} 個檔案，合計 ${formatBytes(totalBytes)}。提醒：附件總容量已超過 10 MB。`;
    } else {
        attachmentSummary.textContent =
            `已選擇 ${selectedAttachments.length} 個檔案，合計 ${formatBytes(totalBytes)}。`;
    }
}

// 選擇新附件時，加入現有清單
attachmentInput.addEventListener("change", () => {

    const incomingFiles = Array.from(attachmentInput.files || []);

    // 清空原生選擇框，讓同一檔案之後也可以再次選取
    attachmentInput.value = "";

    // 避免重複加入相同檔案
    const existingKeys = new Set(
        selectedAttachments.map(file =>
            `${file.name}|${file.size}|${file.lastModified}`
        )
    );

    const newFiles = incomingFiles.filter(file => {
        const key = `${file.name}|${file.size}|${file.lastModified}`;

        if (existingKeys.has(key)) return false;

        existingKeys.add(key);
        return true;
    });

    const candidateFiles = [
        ...selectedAttachments,
        ...newFiles
    ];

    const validation = validateAttachmentFiles(candidateFiles);

    // 新增後不合法，就保留原本的附件
    if (!validation.valid) {
        renderAttachmentUI(validation.message);
        return;
    }

    selectedAttachments = candidateFiles;

    renderAttachmentUI();
});

// 提交前再次檢查
function inspectAttachments() {

    const validation = validateAttachmentFiles(selectedAttachments);

    if (!validation.valid) {
        renderAttachmentUI(validation.message);
        return {
            valid: false,
            totalBytes: 0
        };
    }

    renderAttachmentUI();

    return {
        valid: true,
        totalBytes: validation.totalBytes
    };
}


// 目前只做資料檢查，不送入 Firestore，避免在安全規則尚未調整前造成假成功。
// questionForm.addEventListener("submit", (event) => {
//     event.preventDefault();

//     if (!questionForm.reportValidity()) return;

//     const attachmentCheck = inspectAttachments();
//     if (!attachmentCheck.valid) return;

//     // if (deadlineInput.value && preferredDateInput.value && preferredDateInput.value > deadlineInput.value) {
//     //     alert("希望安排日期不能晚於希望回覆期限，請重新選擇。");
//     //     return;
//     // }

//     const visibility = document.getElementById("publicConsent").checked ? "public" : "hidden";
//     const subject = subjectSelect.value;
//     let routingMessage = "後續通知符合此科目的教師。";
//     if (subject === "校定必修") {
//         routingMessage = "後續通知有勾選「我是必修教師」的教師。";
//     } else if (subject === "其他") {
//         routingMessage = "後續通知管理員及相關教職員，評估是否新增科目。";
//     }

//     alert(
//         `表單檢查完成！\n\n` +
//         `科目：${subject}\n` +
//         `公開設定：${visibility === "public" ? "願意公開" : "不公開"}\n` +
//         `${routingMessage}\n\n` +
//         `目前尚未連接 Firestore、附件儲存及 Email 通知，因此資料沒有送出或保存。`
//     );
// });


// questionForm.addEventListener("reset", () => {
//     window.setTimeout(() => {
//         charCount.textContent = "0 / 10000";
//         attachmentSummary.className = "attachment-summary";
//         attachmentSummary.textContent = "尚未選擇附件。";
//         // preferredDateInput.max = "";
//     }, 0);
// });


questionForm.addEventListener("reset", () => {

    window.setTimeout(() => {

        charCount.textContent = "0 / 10000";

        // 清除附件
        selectedAttachments = [];
        attachmentInput.value = "";
        renderAttachmentUI();

        // 清除可配合時間
        selectedTimeSlots = [];
        updateAvailabilitySummary();
        renderAvailabilityRows();
        closeAvailabilityModal();

    }, 0);

});



// ===== 帳號下拉選單 =====

const accountArea = document.getElementById("accountArea");
const accountButton = document.getElementById("accountButton");
const accountMenu = document.getElementById("accountMenu");

const accountUsername = document.getElementById("accountUsername");
const accountSettingsButton = document.getElementById("accountSettingsButton");
const accountLogoutButton = document.getElementById("accountLogoutButton");


// 更新使用者名稱
function setStudentUsername(username) {

    accountUsername.textContent =
        username?.trim() || "學生";

}

// 留給 Firebase 登入資料讀取使用
window.setStudentUsername = setStudentUsername;


// 點擊帳號框框
accountButton.addEventListener("click", () => {

    const isOpen = !accountMenu.classList.contains("hidden");

    accountMenu.classList.toggle("hidden", isOpen);

    accountButton.setAttribute(
        "aria-expanded",
        String(!isOpen)
    );

});


// // 點擊帳號設定
// accountSettingsButton.addEventListener("click", () => {

//     accountMenu.classList.add("hidden");

//     accountButton.setAttribute("aria-expanded", "false");

//     alert("帳號設定功能正在製作中，敬請期待。");

// });
accountSettingsButton.addEventListener("click", () => {
    accountMenu.classList.add("hidden");
    accountButton.setAttribute("aria-expanded", "false");
});

// 點擊登出按鈕
accountLogoutButton.addEventListener("click", () => {

    accountMenu.classList.add("hidden");
    logout = confirm("確定要登出嗎？你將會返回首頁。");
    //alert("你已登出，將返回登入頁面。");
    if (logout) {
        window.location.replace("../index.html");
    }

});


// 點擊其他地方，自動收起選單
document.addEventListener("click", (event) => {

    if (!accountArea.contains(event.target)) {

        accountMenu.classList.add("hidden");

        accountButton.setAttribute("aria-expanded", "false");

    }

});

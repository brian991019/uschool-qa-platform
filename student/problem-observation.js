import { auth, db } from "../login/firebase.js";

import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

import {
    collection,
    query,
    where,
    orderBy,
    onSnapshot,
    doc,
    getDoc,
    getDocs,
    getCountFromServer,
    runTransaction,
    serverTimestamp,
    Timestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

// 本模組只處理學生專區的「問題觀摩」。
// 不接管 student/script.js 的導覽列、提問表單、帳號選單或登出功能。

const browseSection = document.getElementById("browseSection");

if (!browseSection) {
    console.warn("找不到 browseSection，問題觀摩模組未啟動。");
} else {
    const unansweredTab = document.getElementById("unansweredTab");
    const answeredTab = document.getElementById("answeredTab");
    const unansweredPanel = document.getElementById("unansweredPanel");
    const answeredPanel = document.getElementById("answeredPanel");

    const PAGE_SIZE = { good: 5, normal: 10 };
    const DAY_MS = 24 * 60 * 60 * 1000;
    const PUBLIC_QUESTION_DAYS = 365;
    const RULE_TIME_BUFFER_MS = 60 * 1000;

    let allQuestions = [];
    let activeTab = "unanswered";
    let currentUser = null;
    let currentStudentName = "";
    let isActiveStudent = false;
    let unsubscribeQuestions = null;
    let renderVersion = 0;
    let authChangeVersion = 0;

    const pages = {
        unanswered: { good: 1, normal: 1 },
        answered: { good: 1, normal: 1 }
    };

    function getDate(value) {
        if (!value) return null;
        if (typeof value.toDate === "function") return value.toDate();
        if (value instanceof Date) return value;
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }

    function getTime(value) {
        return getDate(value)?.getTime() ?? 0;
    }

    function formatDate(value) {
        const date = getDate(value);
        if (!date) return "時間未記錄";

        return date.toLocaleString("zh-TW", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    function getExpiryCutoff() {
        return new Date(
            Date.now() - PUBLIC_QUESTION_DAYS * DAY_MS + RULE_TIME_BUFFER_MS
        );
    }

    function isNotExpired(question) {
        const createdAt = getDate(question.createdAt);
        return createdAt !== null && createdAt >= getExpiryCutoff();
    }

    function isAnswered(question) {
        return ["answered", "completed"].includes(question.progressStatus);
    }

    function getEndorsementCount(question) {
        const value = Number(question.endorsementCount ?? 0);
        return Number.isFinite(value) && value > 0 ? value : 0;
    }

    function questionRef(questionId) {
        return doc(db, "questions", questionId);
    }

    function endorsementRef(questionId, studentId) {
        return doc(db, "questions", questionId, "endorsements", studentId);
    }

    function commentsCollection(questionId) {
        return collection(db, "questions", questionId, "comments");
    }

    function commentRef(questionId, commentId) {
        return doc(db, "questions", questionId, "comments", commentId);
    }

    function commentKeyRef(questionId, keyId) {
        return doc(db, "questions", questionId, "commentKeys", keyId);
    }

    function getLegacyComments(question) {
        // 舊版留言曾存在 questions/{questionId}.comments 陣列。
        // 舊留言保留唯讀顯示；新留言一律寫入 comments 子集合。
        return Array.isArray(question.comments)
            ? question.comments.map((item, index) => ({
                ...item,
                id: null,
                isLegacy: true,
                legacyIndex: index
            }))
            : [];
    }

    function setEmptyState(container, message) {
        if (!container) return;
        const empty = document.createElement("p");
        empty.className = "browse-empty-state";
        empty.textContent = message;
        container.replaceChildren(empty);
    }

    function showAllListMessages(message) {
        [
            "unansweredGoodList",
            "unansweredNormalList",
            "answeredGoodList",
            "answeredNormalList"
        ].forEach(id => setEmptyState(document.getElementById(id), message));
    }

    function createButton(label, action, questionId, className, commentId = "") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = label;
        button.dataset.action = action;
        button.dataset.questionId = questionId;
        if (commentId) button.dataset.commentId = commentId;
        return button;
    }

    function createCommentItem(comment, questionId) {
        const item = document.createElement("article");
        item.className = "browse-comment-item";
        if (comment.id) item.dataset.commentId = comment.id;

        const header = document.createElement("div");
        header.className = "browse-comment-meta";

        const author = document.createElement("strong");
        author.textContent = comment.authorName || "同學";

        const time = document.createElement("time");
        time.textContent = formatDate(comment.createdAt);

        header.append(author, time);

        const content = document.createElement("p");
        content.className = "browse-comment-content";
        content.textContent = comment.content || "";

        item.append(header, content);

        // 舊版陣列留言沒有 authorId / 文件 ID，先保留唯讀顯示。
        const canManage = Boolean(
            !comment.isLegacy &&
            comment.id &&
            currentUser &&
            comment.authorId === currentUser.uid
        );

        if (canManage) {
            const actions = document.createElement("div");
            actions.className = "browse-comment-actions";

            actions.append(
                createButton("修改", "edit-comment", questionId, "browse-comment-manage-button", comment.id),
                createButton("收回", "delete-comment", questionId, "browse-comment-manage-button is-danger", comment.id)
            );

            const editor = document.createElement("div");
            editor.className = "browse-comment-editor";
            editor.hidden = true;

            const editTextarea = document.createElement("textarea");
            editTextarea.className = "browse-comment-edit-input";
            editTextarea.maxLength = 2000;
            editTextarea.rows = 3;
            editTextarea.value = comment.content || "";
            editTextarea.setAttribute("aria-label", "修改留言內容");

            const editFooter = document.createElement("div");
            editFooter.className = "browse-comment-footer";

            const editCounter = document.createElement("span");
            editCounter.className = "browse-comment-counter";
            editCounter.textContent = `${editTextarea.value.length} / 2000`;

            const editButtons = document.createElement("div");
            editButtons.className = "browse-comment-edit-actions";
            editButtons.append(
                createButton("取消", "cancel-edit-comment", questionId, "browse-comment-cancel-button", comment.id),
                createButton("儲存修改", "save-edit-comment", questionId, "browse-comment-submit-button", comment.id)
            );

            editFooter.append(editCounter, editButtons);
            editor.append(editTextarea, editFooter);
            item.append(actions, editor);
        }

        return item;
    }

    async function getQuestionCommentCount(question) {
        const legacyCount = getLegacyComments(question).length;

        try {
            const aggregate = await getCountFromServer(commentsCollection(question.id));
            return legacyCount + aggregate.data().count;
        } catch (error) {
            console.error(`讀取問題 ${question.id} 的留言數量失敗：`, error);
            return legacyCount;
        }
    }

    async function createQuestionCard(question, version) {
        const card = document.createElement("article");
        card.className = "browse-question-card";

        const meta = document.createElement("div");
        meta.className = "browse-question-meta";

        const subject = document.createElement("span");
        subject.className = "browse-question-subject";
        subject.textContent = question.subject || "其他";

        const author = document.createElement("span");
        if (question.isAnonymous) {
            author.textContent = "提問者：❌匿名";
        } else {
            author.textContent = `提問者：${question.authorName || "同學"}`;
        }

        const date = document.createElement("time");
        date.textContent = formatDate(question.createdAt);

        const status = document.createElement("span");
        status.className = `browse-reply-status ${isAnswered(question) ? "is-answered" : "is-unanswered"}`;
        status.textContent = isAnswered(question) ? "已回覆" : "未回覆";

        meta.append(subject, author, date, status);

        const title = document.createElement("h3");
        title.textContent = question.title || "未命名提問";

        const content = document.createElement("p");
        content.className = "browse-question-content";
        content.textContent = question.content || "沒有補充說明。";

        const actions = document.createElement("div");
        actions.className = "browse-question-actions";

        const voteButton = createButton(
            "讀取附議狀態…",
            "toggle-endorsement",
            question.id,
            "browse-endorsement-button"
        );
        voteButton.disabled = true;

        const voteCount = document.createElement("span");
        voteCount.className = "browse-endorsement-count";
        voteCount.textContent = `附議 ${getEndorsementCount(question)}`;

        let hasEndorsed = false;
        let commentCount = 0;

        try {
            const [voteSnapshot, count] = await Promise.all([
                getDoc(endorsementRef(question.id, currentUser.uid)),
                getQuestionCommentCount(question)
            ]);
            hasEndorsed = voteSnapshot.exists();
            commentCount = count;
        } catch (error) {
            console.error("讀取問題互動狀態失敗：", error);
        }

        if (version !== renderVersion) return null;

        voteButton.disabled = false;
        voteButton.textContent = hasEndorsed ? "已附議" : "好問題";
        voteButton.classList.toggle("is-endorsed", hasEndorsed);
        voteButton.setAttribute("aria-pressed", String(hasEndorsed));
        actions.append(voteButton, voteCount);

        card.append(meta, title, content, actions);

        // 已回覆項目不顯示留言功能。
        if (!isAnswered(question)) {
            const commentArea = document.createElement("div");
            commentArea.className = "browse-comment-area";

            if (commentCount > 0) {
                const viewButton = createButton(
                    `查看留言（${commentCount}）`,
                    "toggle-comments",
                    question.id,
                    "browse-comment-view-button"
                );
                viewButton.setAttribute("aria-expanded", "false");

                const commentList = document.createElement("div");
                commentList.className = "browse-comment-list";
                commentList.hidden = true;
                commentList.dataset.loaded = "false";

                commentArea.append(viewButton, commentList);
            }

            commentArea.appendChild(document.createElement("br"));

            const addCommentButton = createButton(
                "我要留言",
                "toggle-comment-form",
                question.id,
                "browse-comment-add-button"
            );
            addCommentButton.setAttribute("aria-expanded", "false");

            const composer = document.createElement("div");
            composer.className = "browse-comment-composer";
            composer.hidden = true;

            const helpText = document.createElement("p");
            helpText.className = "browse-comment-help";
            helpText.textContent = "目前留言暫不支持文件，僅接受文字，請見諒";

            const textarea = document.createElement("textarea");
            textarea.className = "browse-comment-input";
            textarea.maxLength = 2000;
            textarea.rows = 4;
            textarea.placeholder = "請輸入留言（最多 2000 字）";

            const footer = document.createElement("div");
            footer.className = "browse-comment-footer";

            const counter = document.createElement("span");
            counter.className = "browse-comment-counter";
            counter.textContent = "0 / 2000";

            const submitButton = createButton(
                "送出留言",
                "submit-comment",
                question.id,
                "browse-comment-submit-button"
            );

            footer.append(counter, submitButton);
            composer.append(helpText, textarea, footer);
            commentArea.append(addCommentButton, composer);
            card.appendChild(commentArea);
        }

        return card;
    }

    function questionsForTab(tabName) {
        return allQuestions.filter(question => {
            if (!isNotExpired(question)) return false;
            if (question.progressStatus === "withdrawn") return false;
            return tabName === "answered" ? isAnswered(question) : !isAnswered(question);
        });
    }

    function questionsForList(tabName, kind) {
        const questions = questionsForTab(tabName);

        if (kind === "good") {
            return questions
                .filter(question => getEndorsementCount(question) > 0)
                .sort((a, b) =>
                    getEndorsementCount(b) - getEndorsementCount(a) ||
                    getTime(b.createdAt) - getTime(a.createdAt)
                );
        }

        return questions
            .filter(question => getEndorsementCount(question) === 0)
            .sort((a, b) => getTime(b.createdAt) - getTime(a.createdAt));
    }

    async function renderList({
        questions,
        listId,
        paginationId,
        pageInfoId,
        tabName,
        kind,
        pageSize,
        emptyMessage,
        version
    }) {
        const container = document.getElementById(listId);
        const pagination = document.getElementById(paginationId);
        const pageInfo = document.getElementById(pageInfoId);
        if (!container || !pagination || !pageInfo) return;

        const totalPages = Math.max(1, Math.ceil(questions.length / pageSize));
        pages[tabName][kind] = Math.min(Math.max(1, pages[tabName][kind]), totalPages);

        const currentPage = pages[tabName][kind];
        const start = (currentPage - 1) * pageSize;
        const pageQuestions = questions.slice(start, start + pageSize);

        container.replaceChildren();

        if (pageQuestions.length === 0) {
            setEmptyState(container, emptyMessage);
        } else {
            const cards = await Promise.all(
                pageQuestions.map(question => createQuestionCard(question, version))
            );
            if (version !== renderVersion) return;
            cards.filter(Boolean).forEach(card => container.appendChild(card));
        }

        if (version !== renderVersion) return;

        pageInfo.textContent = `第 ${currentPage} / ${totalPages} 頁`;
        const previous = pagination.querySelector('[data-page-direction="-1"]');
        const next = pagination.querySelector('[data-page-direction="1"]');

        // 每次 render 都明確重設 disabled，避免 HTML 初始 disabled 狀態殘留。
        if (previous) {
            previous.disabled = currentPage <= 1;
            previous.setAttribute("aria-disabled", String(previous.disabled));
        }
        if (next) {
            next.disabled = currentPage >= totalPages;
            next.setAttribute("aria-disabled", String(next.disabled));
        }
    }

    async function renderActiveTab() {
        const version = ++renderVersion;
        const questions = questionsForTab(activeTab);
        const prefix = activeTab === "unanswered" ? "unanswered" : "answered";

        await Promise.all([
            renderList({
                questions: questionsForList(activeTab, "good"),
                listId: `${prefix}GoodList`,
                paginationId: `${prefix}GoodPagination`,
                pageInfoId: `${prefix}GoodPageInfo`,
                tabName: activeTab,
                kind: "good",
                pageSize: PAGE_SIZE.good,
                emptyMessage: "目前無內容，點擊「好問題」就會顯示於此",
                version
            }),
            renderList({
                questions: questionsForList(activeTab, "normal"),
                listId: `${prefix}NormalList`,
                paginationId: `${prefix}NormalPagination`,
                pageInfoId: `${prefix}NormalPageInfo`,
                tabName: activeTab,
                kind: "normal",
                pageSize: PAGE_SIZE.normal,
                emptyMessage: "快去發問吧～",
                version
            })
        ]);
    }

    function setActiveTab(tabName) {
        activeTab = tabName;
        const unanswered = tabName === "unanswered";

        unansweredTab.classList.toggle("active", unanswered);
        answeredTab.classList.toggle("active", !unanswered);
        unansweredTab.setAttribute("aria-selected", String(unanswered));
        answeredTab.setAttribute("aria-selected", String(!unanswered));
        unansweredPanel.classList.toggle("hidden", !unanswered);
        answeredPanel.classList.toggle("hidden", unanswered);

        renderActiveTab();
    }

    unansweredTab.addEventListener("click", () => setActiveTab("unanswered"));
    answeredTab.addEventListener("click", () => setActiveTab("answered"));

    // 分頁按鈕直接綁定事件，不依賴外層委派事件；每個區塊有獨立頁碼。
    browseSection.querySelectorAll(".browse-pagination button[data-page-direction]")
        .forEach(button => {
            button.addEventListener("click", () => {
                if (button.disabled) return;

                const tabName = button.dataset.tab;
                const kind = button.dataset.kind;
                const direction = Number(button.dataset.pageDirection);

                if (!pages[tabName] || !PAGE_SIZE[kind] || ![-1, 1].includes(direction)) {
                    console.warn("分頁按鈕設定不正確：", button);
                    return;
                }

                const listQuestions = questionsForList(tabName, kind);
                const maxPages = Math.max(1, Math.ceil(listQuestions.length / PAGE_SIZE[kind]));
                const nextPage = Math.max(
                    1,
                    Math.min(maxPages, pages[tabName][kind] + direction)
                );

                if (nextPage === pages[tabName][kind]) return;
                pages[tabName][kind] = nextPage;

                if (tabName === activeTab) renderActiveTab();
            });
        });

    async function toggleEndorsement(questionId, button) {
        if (!currentUser || !isActiveStudent) return;
        button.disabled = true;

        try {
            const qRef = questionRef(questionId);
            const voteRef = endorsementRef(questionId, currentUser.uid);

            await runTransaction(db, async transaction => {
                const [questionSnapshot, voteSnapshot] = await Promise.all([
                    transaction.get(qRef),
                    transaction.get(voteRef)
                ]);

                if (!questionSnapshot.exists()) {
                    throw new Error("這筆問題已不存在。");
                }

                const data = questionSnapshot.data();
                const createdAt = getDate(data.createdAt);
                const expired = !createdAt || createdAt < getExpiryCutoff();

                if (data.status !== "public" || expired || data.progressStatus === "withdrawn") {
                    throw new Error("這筆問題已隱藏或過期，無法附議。");
                }

                const count = Math.max(0, Number(data.endorsementCount ?? 0));

                if (voteSnapshot.exists()) {
                    if (count <= 0) {
                        throw new Error("附議數量資料不一致，請聯絡管理員。");
                    }
                    transaction.delete(voteRef);
                    transaction.update(qRef, { endorsementCount: count - 1 });
                } else {
                    transaction.set(voteRef, {
                        studentId: currentUser.uid,
                        createdAt: serverTimestamp()
                    });
                    transaction.update(qRef, { endorsementCount: count + 1 });
                }
            });
        } catch (error) {
            console.error("附議操作失敗：", error);
            alert(error.message || "附議操作失敗，請稍後再試。");
        } finally {
            button.disabled = false;
        }
    }

    function normalizeCommentForDuplicateCheck(content) {
        return content.trim().replace(/\s+/gu, " ").toLocaleLowerCase("zh-TW");
    }

    async function createCommentKeyId(studentId, content) {
        if (!globalThis.crypto?.subtle) {
            throw new Error("目前瀏覽器無法使用安全雜湊功能，請改用 HTTPS 或 localhost 開啟平台。");
        }

        const normalized = normalizeCommentForDuplicateCheck(content);
        const bytes = new TextEncoder().encode(`${studentId}\u0000${normalized}`);
        const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
        const hash = Array.from(new Uint8Array(digest))
            .map(value => value.toString(16).padStart(2, "0"))
            .join("");

        return hash;
    }

    function isQuestionCommentable(questionData) {
        const createdAt = getDate(questionData.createdAt);
        return questionData.status === "public"
            && Boolean(createdAt)
            && createdAt >= getExpiryCutoff()
            && (questionData.progressStatus || "waiting") === "waiting";
    }

    async function submitComment(questionId, textarea, button) {
        if (!currentUser || !isActiveStudent) return;

        const content = textarea.value.trim();
        if (!content) {
            alert("請先輸入留言內容。");
            textarea.focus();
            return;
        }
        if (content.length > 2000) {
            alert("留言最多只能輸入 2000 字。");
            return;
        }

        button.disabled = true;
        try {
            const qRef = questionRef(questionId);
            const newCommentRef = doc(commentsCollection(questionId));
            const keyId = await createCommentKeyId(currentUser.uid, content);
            const newKeyRef = commentKeyRef(questionId, keyId);

            await runTransaction(db, async transaction => {
                const [questionSnapshot, keySnapshot] = await Promise.all([
                    transaction.get(qRef),
                    transaction.get(newKeyRef)
                ]);

                if (!questionSnapshot.exists()) throw new Error("這筆問題已不存在。");
                const data = questionSnapshot.data();

                if (!isQuestionCommentable(data)) {
                    throw new Error("這筆問題已回覆、隱藏或過期，暫時無法留言。");
                }
                if (keySnapshot.exists()) {
                    throw new Error("你已經發表過相同內容的留言，請勿重複提交。");
                }

                transaction.set(newCommentRef, {
                    authorId: currentUser.uid,
                    authorName: currentStudentName || "學生",
                    content,
                    duplicateKey: keyId,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                });

                transaction.set(newKeyRef, {
                    authorId: currentUser.uid,
                    commentId: newCommentRef.id,
                    createdAt: serverTimestamp()
                });
            });

            textarea.value = "";
            const counter = textarea.closest(".browse-comment-composer")
                ?.querySelector(".browse-comment-counter");
            if (counter) counter.textContent = "0 / 2000";

            // 新留言寫入子集合後，主問題文件不會改變；手動重新 render 以更新留言數量按鈕。
            await renderActiveTab();
        } catch (error) {
            console.error("留言提交失敗：", error);
            alert(error.message || "留言提交失敗，請確認 Firestore 安全規則。");
        } finally {
            button.disabled = false;
        }
    }

    async function saveCommentEdit(questionId, commentId, textarea, button) {
        if (!currentUser || !isActiveStudent) return;

        const content = textarea.value.trim();
        if (!content) {
            alert("留言不可為空白。");
            textarea.focus();
            return;
        }
        if (content.length > 2000) {
            alert("留言最多只能輸入 2000 字。");
            return;
        }

        button.disabled = true;
        try {
            const newKeyId = await createCommentKeyId(currentUser.uid, content);
            const qRef = questionRef(questionId);
            const cRef = commentRef(questionId, commentId);

            await runTransaction(db, async transaction => {
                const commentSnapshot = await transaction.get(cRef);
                if (!commentSnapshot.exists()) throw new Error("這則留言已不存在。");

                const commentData = commentSnapshot.data();
                if (commentData.authorId !== currentUser.uid) {
                    throw new Error("只能修改自己發表的留言。");
                }

                const oldKeyId = commentData.duplicateKey;
                if (!oldKeyId) throw new Error("這則舊留言缺少防重複索引，暫時無法修改。");

                const oldKeyRef = commentKeyRef(questionId, oldKeyId);
                const newKeyRef = commentKeyRef(questionId, newKeyId);
                const [questionSnapshot, oldKeySnapshot, newKeySnapshot] = await Promise.all([
                    transaction.get(qRef),
                    transaction.get(oldKeyRef),
                    oldKeyId === newKeyId ? Promise.resolve(null) : transaction.get(newKeyRef)
                ]);

                if (!questionSnapshot.exists()) throw new Error("這筆問題已不存在。");
                if (!isQuestionCommentable(questionSnapshot.data())) {
                    throw new Error("問題已回覆、隱藏或過期，目前不能修改留言。");
                }
                if (!oldKeySnapshot.exists()) {
                    throw new Error("留言防重複索引不存在，請聯絡管理員。");
                }
                if (oldKeyId !== newKeyId && newKeySnapshot?.exists()) {
                    throw new Error("你已經發表過相同內容的留言，不能修改成重複內容。");
                }

                transaction.update(cRef, {
                    content,
                    duplicateKey: newKeyId,
                    updatedAt: serverTimestamp()
                });

                if (oldKeyId !== newKeyId) {
                    transaction.delete(oldKeyRef);
                    transaction.set(newKeyRef, {
                        authorId: currentUser.uid,
                        commentId,
                        createdAt: serverTimestamp()
                    });
                }
            });

            await renderActiveTab();
        } catch (error) {
            console.error("修改留言失敗：", error);
            alert(error.message || "修改留言失敗，請稍後再試。");
        } finally {
            button.disabled = false;
        }
    }

    async function deleteComment(questionId, commentId, button) {
        if (!currentUser || !isActiveStudent) return;
        if (!confirm("確定要收回這則留言嗎？收回後將不再顯示。")) return;

        button.disabled = true;
        try {
            const qRef = questionRef(questionId);
            const cRef = commentRef(questionId, commentId);

            await runTransaction(db, async transaction => {
                const [questionSnapshot, commentSnapshot] = await Promise.all([
                    transaction.get(qRef),
                    transaction.get(cRef)
                ]);

                if (!questionSnapshot.exists()) throw new Error("這筆問題已不存在。");
                if (!commentSnapshot.exists()) throw new Error("這則留言已不存在。");

                const questionData = questionSnapshot.data();
                const commentData = commentSnapshot.data();

                if (commentData.authorId !== currentUser.uid) {
                    throw new Error("只能收回自己發表的留言。");
                }
                if (!isQuestionCommentable(questionData)) {
                    throw new Error("問題已回覆、隱藏或過期，目前不能收回留言。");
                }

                const keyId = commentData.duplicateKey;
                if (!keyId) throw new Error("留言防重複索引不存在，請聯絡管理員。");

                const keyRef = commentKeyRef(questionId, keyId);
                const keySnapshot = await transaction.get(keyRef);
                if (!keySnapshot.exists()) {
                    throw new Error("留言防重複索引不存在，請聯絡管理員。");
                }

                transaction.delete(cRef);
                transaction.delete(keyRef);
            });

            await renderActiveTab();
        } catch (error) {
            console.error("收回留言失敗：", error);
            alert(error.message || "收回留言失敗，請稍後再試。");
        } finally {
            button.disabled = false;
        }
    }

    async function loadComments(questionId, list) {
        list.replaceChildren();
        setEmptyState(list, "正在載入留言……");

        try {
            const [questionSnapshot, commentsSnapshot] = await Promise.all([
                getDoc(questionRef(questionId)),
                getDocs(query(
                    commentsCollection(questionId),
                    orderBy("createdAt", "asc")
                ))
            ]);

            if (!questionSnapshot.exists()) throw new Error("這筆問題已不存在。");

            const question = questionSnapshot.data();
            const legacyComments = getLegacyComments(question);
            const currentComments = commentsSnapshot.docs.map(document => ({
                id: document.id,
                ...document.data(),
                isLegacy: false
            }));

            list.replaceChildren();
            const allComments = [...legacyComments, ...currentComments]
                .sort((a, b) => getTime(a.createdAt) - getTime(b.createdAt));

            if (allComments.length === 0) {
                setEmptyState(list, "目前沒有留言。");
            } else {
                allComments.forEach(comment => {
                    list.appendChild(createCommentItem(comment, questionId));
                });
            }

            list.dataset.loaded = "true";
        } catch (error) {
            console.error("讀取留言失敗：", error);
            setEmptyState(list, "目前無法載入留言，請稍後再試。");
            list.dataset.loaded = "false";
        }
    }

    browseSection.addEventListener("click", async event => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        const button = target.closest("button[data-action]");
        if (!button || !browseSection.contains(button)) return;

        const questionId = button.dataset.questionId;
        const commentId = button.dataset.commentId;
        const action = button.dataset.action;
        const card = button.closest(".browse-question-card");

        if (action === "toggle-endorsement") {
            await toggleEndorsement(questionId, button);
            return;
        }
        if (!card) return;

        if (action === "toggle-comments") {
            const list = card.querySelector(".browse-comment-list");
            if (!list) return;

            if (list.hidden) {
                list.hidden = false;
                button.textContent = `收起留言（${button.textContent.match(/\d+/)?.[0] || 0}）`;
                button.setAttribute("aria-expanded", "true");
                if (list.dataset.loaded !== "true") await loadComments(questionId, list);
            } else {
                list.hidden = true;
                button.textContent = `查看留言（${button.textContent.match(/\d+/)?.[0] || 0}）`;
                button.setAttribute("aria-expanded", "false");
            }
            return;
        }

        if (action === "toggle-comment-form") {
            const composer = card.querySelector(".browse-comment-composer");
            if (composer) {
                composer.hidden = !composer.hidden;
                button.setAttribute("aria-expanded", String(!composer.hidden));
                if (!composer.hidden) composer.querySelector("textarea")?.focus();
            }
            return;
        }

        if (action === "submit-comment") {
            const textarea = card.querySelector(".browse-comment-input");
            if (textarea) await submitComment(questionId, textarea, button);
            return;
        }

        if (action === "edit-comment") {
            const item = button.closest(".browse-comment-item");
            const editor = item?.querySelector(".browse-comment-editor");
            if (editor) {
                editor.hidden = false;
                editor.querySelector("textarea")?.focus();
            }
            return;
        }

        if (action === "cancel-edit-comment") {
            const editor = button.closest(".browse-comment-editor");
            if (editor) editor.hidden = true;
            return;
        }

        if (action === "save-edit-comment") {
            const editor = button.closest(".browse-comment-editor");
            const textarea = editor?.querySelector(".browse-comment-edit-input");
            if (textarea && commentId) {
                await saveCommentEdit(questionId, commentId, textarea, button);
            }
            return;
        }

        if (action === "delete-comment" && commentId) {
            await deleteComment(questionId, commentId, button);
        }
    });

    browseSection.addEventListener("input", event => {
        const target = event.target;
        if (!(target instanceof HTMLTextAreaElement)) return;

        const isComposer = target.classList.contains("browse-comment-input");
        const isEditor = target.classList.contains("browse-comment-edit-input");
        if (!isComposer && !isEditor) return;

        const counter = target.closest(isComposer ? ".browse-comment-composer" : ".browse-comment-editor")
            ?.querySelector(".browse-comment-counter");
        if (counter) counter.textContent = `${target.value.length} / 2000`;
    });

    function startQuestionListener() {
        const cutoff = Timestamp.fromDate(getExpiryCutoff());
        const publicQuestionsQuery = query(
            collection(db, "questions"),
            where("status", "==", "public"),
            where("createdAt", ">=", cutoff),
            orderBy("createdAt", "desc")
        );

        showAllListMessages("正在載入公開問題……");

        unsubscribeQuestions = onSnapshot(
            publicQuestionsQuery,
            snapshot => {
                allQuestions = snapshot.docs
                    .map(document => ({ id: document.id, ...document.data() }))
                    .filter(question =>
                        question.progressStatus !== "withdrawn" && isNotExpired(question)
                    );

                renderActiveTab();
            },
            error => {
                console.error("讀取公開問題失敗：", error);
                const message = error.code === "failed-precondition"
                    ? "公開問題需要建立 Firestore 複合索引，請查看 Console 提供的建立索引連結。"
                    : "目前無法載入公開問題，請確認 Firestore 安全規則及網路連線。";
                showAllListMessages(message);
            }
        );
    }

    onAuthStateChanged(auth, async user => {
        const thisAuthChange = ++authChangeVersion;

        if (unsubscribeQuestions) {
            unsubscribeQuestions();
            unsubscribeQuestions = null;
        }

        currentUser = user;
        currentStudentName = "";
        isActiveStudent = false;
        allQuestions = [];
        pages.unanswered.good = 1;
        pages.unanswered.normal = 1;
        pages.answered.good = 1;
        pages.answered.normal = 1;

        if (!user) {
            showAllListMessages("請先登入有效的學生帳號，才能使用學生專區。");
            return;
        }

        try {
            const userSnapshot = await getDoc(doc(db, "users", user.uid));
            if (thisAuthChange !== authChangeVersion) return;

            if (!userSnapshot.exists()) {
                showAllListMessages("找不到學生帳號資料，請重新登入。");
                return;
            }

            const userData = userSnapshot.data();
            if (userData.role !== "student" || userData.status !== "active") {
                showAllListMessages("此功能僅開放有效的學生帳號使用。");
                return;
            }

            currentStudentName = userData.name || userData.username || "學生";
            isActiveStudent = true;
            startQuestionListener();
        } catch (error) {
            console.error("驗證學生帳號失敗：", error);
            showAllListMessages("無法確認學生帳號資料，請重新登入。");
        }
    });

    console.log("Uschool QA Platform：學生問題觀摩模組已載入。");
}

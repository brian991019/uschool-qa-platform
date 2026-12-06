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
    runTransaction,
    serverTimestamp,
    Timestamp
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";

// 這支模組只負責學生專區的「問題觀摩」。
// 不接管學生頁原有導覽列、提問表單、帳號選單或登出功能。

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
    // 稍微往前收緊查詢邊界，降低用戶端時間與 Rules request.time 的秒差影響。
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

    function createButton(label, action, questionId, className) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = label;
        button.dataset.action = action;
        button.dataset.questionId = questionId;
        return button;
    }

    function createCommentItem(comment) {
        const item = document.createElement("article");
        item.className = "browse-comment-item";

        const header = document.createElement("div");
        header.className = "browse-comment-meta";

        const author = document.createElement("strong");
        author.textContent = comment.authorName || "同學";

        const time = document.createElement("time");
        time.textContent = formatDate(comment.createdAt);

        const content = document.createElement("p");
        content.textContent = comment.content || "";

        header.append(author, time);
        item.append(header, content);
        return item;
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
        author.textContent = `提問者：${question.authorName || "同學"}`;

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
        try {
            const voteSnapshot = await getDoc(
                endorsementRef(question.id, currentUser.uid)
            );
            hasEndorsed = voteSnapshot.exists();
        } catch (error) {
            console.error("讀取個人附議狀態失敗：", error);
        }

        if (version !== renderVersion) return null;

        voteButton.disabled = false;
        voteButton.textContent = hasEndorsed ? "已附議" : "好問題";
        voteButton.classList.toggle("is-endorsed", hasEndorsed);
        voteButton.setAttribute("aria-pressed", String(hasEndorsed));
        actions.append(voteButton, voteCount);

        card.append(meta, title, content, actions);

        // 已回覆或已完成的問題不建立留言區，只允許查看及附議。
        if (!isAnswered(question)) {
            const comments = Array.isArray(question.comments) ? question.comments : [];
            const commentArea = document.createElement("div");
            commentArea.className = "browse-comment-area";

            if (comments.length > 0) {
                const viewButton = createButton(
                    `查看留言（${comments.length}）`,
                    "toggle-comments",
                    question.id,
                    "browse-comment-view-button"
                );

                const commentList = document.createElement("div");
                commentList.className = "browse-comment-list";
                commentList.hidden = true;
                comments.forEach(comment => {
                    commentList.appendChild(createCommentItem(comment));
                });
                commentArea.append(viewButton, commentList);
            }

            commentArea.appendChild(document.createElement("br"));

            const addCommentButton = createButton(
                "我要留言",
                "toggle-comment-form",
                question.id,
                "browse-comment-add-button"
            );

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
        pages[tabName][kind] = Math.min(pages[tabName][kind], totalPages);

        console.log("[分頁診斷]", {
            tabName,
            kind,
            questionCount: questions.length,
            pageSize,
            totalPages,
            currentPage: pages[tabName][kind]
        });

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

        pageInfo.textContent = `第 ${currentPage} / ${totalPages} 頁`;
        const previous = pagination.querySelector('[data-page-direction="-1"]');
        const next = pagination.querySelector('[data-page-direction="1"]');
        if (previous) previous.disabled = currentPage <= 1;
        if (next) next.disabled = currentPage >= totalPages;
    }

    async function renderActiveTab() {
        const version = ++renderVersion;
        const questions = questionsForTab(activeTab);

        const goodQuestions = questions
            .filter(question => getEndorsementCount(question) > 0)
            .sort((a, b) =>
                getEndorsementCount(b) - getEndorsementCount(a) ||
                getTime(b.createdAt) - getTime(a.createdAt)
            );

        const normalQuestions = questions
            .filter(question => getEndorsementCount(question) === 0)
            .sort((a, b) => getTime(b.createdAt) - getTime(a.createdAt));

        const prefix = activeTab === "unanswered" ? "unanswered" : "answered";

        await Promise.all([
            renderList({
                questions: goodQuestions,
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
                questions: normalQuestions,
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

                if (
                    data.status !== "public" ||
                    expired ||
                    data.progressStatus === "withdrawn"
                ) {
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
            const newComment = {
                authorName: currentStudentName || "學生",
                content,
                createdAt: Timestamp.now()
            };

            await runTransaction(db, async transaction => {
                const snapshot = await transaction.get(qRef);
                if (!snapshot.exists()) throw new Error("這筆問題已不存在。");

                const data = snapshot.data();
                const createdAt = getDate(data.createdAt);
                const expired = !createdAt || createdAt < getExpiryCutoff();

                if (
                    data.status !== "public" ||
                    expired ||
                    (data.progressStatus && data.progressStatus !== "waiting")
                ) {
                    throw new Error("這筆問題已回覆、隱藏或過期，暫時無法留言。");
                }

                const oldComments = Array.isArray(data.comments) ? data.comments : [];
                transaction.update(qRef, {
                    comments: [...oldComments, newComment]
                });
            });

            textarea.value = "";
            const counter = textarea.closest(".browse-comment-composer")
                ?.querySelector(".browse-comment-counter");
            if (counter) counter.textContent = "0 / 2000";
        } catch (error) {
            console.error("留言提交失敗：", error);
            alert(error.message || "留言提交失敗，請確認 Firestore 安全規則。");
        } finally {
            button.disabled = false;
        }
    }

    browseSection.addEventListener("click", async event => {
        const target = event.target;
        if (!(target instanceof Element)) return;

        const pageButton = target.closest("button[data-page-direction]");
        if (pageButton) {
            const tabName = pageButton.dataset.tab;
            const kind = pageButton.dataset.kind;
            const direction = Number(pageButton.dataset.pageDirection);
            const maxPages = Math.max(
                1,
                Math.ceil(
                    questionsForTab(tabName).filter(question =>
                        kind === "good"
                            ? getEndorsementCount(question) > 0
                            : getEndorsementCount(question) === 0
                    ).length / PAGE_SIZE[kind]
                )
            );
            pages[tabName][kind] = Math.max(
                1,
                Math.min(maxPages, pages[tabName][kind] + direction)
            );
            if (tabName === activeTab) renderActiveTab();
            return;
        }

        const button = target.closest("button[data-action]");
        if (!button) return;

        const questionId = button.dataset.questionId;
        const action = button.dataset.action;

        if (action === "toggle-endorsement") {
            await toggleEndorsement(questionId, button);
            return;
        }

        const card = button.closest(".browse-question-card");
        if (!card) return;

        if (action === "toggle-comments") {
            const list = card.querySelector(".browse-comment-list");
            if (list) list.hidden = !list.hidden;
            return;
        }

        if (action === "toggle-comment-form") {
            const composer = card.querySelector(".browse-comment-composer");
            if (composer) {
                composer.hidden = !composer.hidden;
                if (!composer.hidden) composer.querySelector("textarea")?.focus();
            }
            return;
        }

        if (action === "submit-comment") {
            const textarea = card.querySelector(".browse-comment-input");
            if (textarea) await submitComment(questionId, textarea, button);
        }
    });

    browseSection.addEventListener("input", event => {
        const target = event.target;
        if (!(target instanceof HTMLTextAreaElement) || !target.classList.contains("browse-comment-input")) {
            return;
        }
        const counter = target.closest(".browse-comment-composer")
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

console.log("auth.js 已載入。");
import { auth, db } from "../login/firebase.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";

import {
    doc,
    getDoc
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";


// ===== 學生頁面登入驗證 =====

//const userLabel = document.querySelector(".user-label");
//WTF？這裡的 .user-label 變數在 index.html 中找不到對應的元素，導致無法顯示使用者名稱。 重新取得元素
const userLabel = document.getElementById("UserName");
console.log(userLabel);

onAuthStateChanged(auth, async (user) => {

    // 沒有登入，返回登入頁
    if (!user) {

        window.location.replace("../login/index.html");
        return;
    }

    try {

        // 讀取目前登入者的個人資料
        const userRef = doc(db, "users", user.uid);

        const userSnap = await getDoc(userRef);

        // 找不到帳號資料
        if (!userSnap.exists()) {

            await signOut(auth);

            alert("找不到學生帳號資料，請重新登入。");

            window.location.replace("../login/index.html");
            return;
        }

        const userData = userSnap.data();

        // 確認身分及帳號狀態
        if (
            userData.role !== "student" ||
            userData.status !== "active"
        ) {

            await signOut(auth);

            alert("此帳號沒有學生專區的使用權限。");

            window.location.replace("../login/index.html");
            return;
        }

        // 顯示真實使用者名稱
        if (userLabel) {


            //userLabel.textContent =
            //    userData.username || userData.name || "學生";
            userLabel.textContent = userData.username || userData.name || "學生";
            console.log("使用者名稱已更新為：", userLabel.textContent);

        }else{
            console.warn("找不到 userLabel 元素，無法顯示使用者名稱。");
        }

        console.log("學生登入驗證成功。");

    } catch (error) {

        console.error("學生登入驗證失敗：", error);

        await signOut(auth);

        alert("無法讀取學生帳號資料，請重新登入。");

        window.location.replace("../login/index.html");

    }

});

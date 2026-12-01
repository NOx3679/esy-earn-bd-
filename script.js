const tg = window.Telegram?.WebApp;

if (tg) {
    tg.ready();
    tg.expand();
}

const API_URL = "https://esy-earn-bd.onrender.com";

let user = null;
let isAuthenticated = false;
let availablePaymentMethods = [];
let referralLink = "";
let referralCode = "";

function formatMoney(amount) {
    const value = Number(amount);
    return (Number.isFinite(value) ? value : 0).toFixed(2);
}

function setMessage(element, message, isError = false) {
    if (!element) return;
    element.textContent = message;
    element.style.color = isError ? "#ff8b8b" : "";
}

async function authenticateTelegram() {
    if (!tg || !tg.initData) {
        console.warn("Open ESY EARN BD from Telegram.");
        return;
    }

    try {
        const response = await fetch(`${API_URL}/api/auth/telegram`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ initData: tg.initData })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Telegram verification failed.");
        }

        user = result.user;
        isAuthenticated = true;

        updateUserProfile();
        updateWallet(result.wallet);
        loadReferralDetails();

    } catch (error) {
        console.error("Authentication error:", error);
        alert("Login verification failed. Please reopen the app from Telegram.");
    }
}

function updateUserProfile() {
    if (!user || !isAuthenticated) return;

    const fullName = [user.first_name, user.last_name]
        .filter(Boolean).join(" ") || "ESY EARN BD User";

    const username = user.username ? "@" + user.username : "Telegram User";

    document.getElementById("userName").textContent = fullName;
    document.getElementById("userUsername").textContent = username;
    document.getElementById("profileName").textContent = fullName;
    document.getElementById("profileUsername").textContent = username;
}

function updateWallet(wallet) {
    if (!wallet) return;

    document.getElementById("balance").textContent = formatMoney(wallet.balance);
    document.getElementById("totalEarnings").textContent = formatMoney(wallet.total_earnings);
    document.getElementById("todayEarnings").textContent = "0.00";

    const primeBalance = document.getElementById("primeWalletBalance");
    if (primeBalance) {
        primeBalance.textContent = formatMoney(wallet.balance);
    }
}

// ================= REFERRAL SYSTEM =================

async function loadReferralDetails() {
    if (!tg || !tg.initData || !isAuthenticated) return;

    try {
        const response = await fetch(`${API_URL}/api/referrals/me`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ initData: tg.initData }),
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Referral details could not be loaded.");
        }

        referralCode = result.referralCode || "";
        referralLink = result.referralLink || "";

        const codeElement = document.getElementById("referralCode");
        const invitedElement = document.getElementById("totalInvited");
        const successfulElement = document.getElementById("successfulReferrals");
        const earningsElement = document.getElementById("referralEarnings");

        if (codeElement) codeElement.textContent = referralCode || "Not available";
        if (invitedElement) invitedElement.textContent = Number(result.totalInvited || 0);
        if (successfulElement) successfulElement.textContent = Number(result.successfulReferrals || 0);
        if (earningsElement) earningsElement.textContent = formatMoney(result.referralEarnings || 0);

    } catch (error) {
        console.error("Referral loading error:", error);

        const codeElement = document.getElementById("referralCode");
        if (codeElement) codeElement.textContent = "লোড হয়নি";
    }
}

// ================= PAYMENT SETTINGS =================

function getPaymentSettingsRows(result) {
    if (Array.isArray(result)) return result;

    const possibleLists = [
        result?.methods,
        result?.settings,
        result?.payment_settings,
        result?.paymentMethods,
        result?.data
    ];

    for (const list of possibleLists) {
        if (Array.isArray(list)) return list;

        if (list && typeof list === "object") {
            return Object.entries(list).map(([method, value]) => ({
                method,
                ...(value || {})
            }));
        }
    }

    return [];
}

function showPaymentInfo(method) {
    const infoBox = document.getElementById("paymentInstructions");
    const selected = availablePaymentMethods.find(item => item.method === method);

    if (!infoBox) return;

    if (!selected) {
        infoBox.innerHTML = '<p class="payment-info-muted">এই মুহূর্তে কোনো পেমেন্ট মেথড নির্বাচন করা হয়নি।</p>';
        return;
    }

    const accountNumber = String(selected.account_number || "").trim();
    const instructions = String(selected.instructions || "").trim();

    if (!accountNumber) {
        infoBox.innerHTML = `
            <strong>${escapeHTML(method)} নম্বর</strong>
            <p class="payment-info-warning">অ্যাডমিন এখনো এই মেথডের পেমেন্ট নম্বর সেট করেননি। অনুগ্রহ করে পরে চেষ্টা করুন।</p>
        `;
        return;
    }

    infoBox.innerHTML = `
        <strong>${escapeHTML(method)}-তে টাকা পাঠান</strong>
        <div class="payment-receiver-number">${escapeHTML(accountNumber)}</div>
        <button type="button" id="copyPaymentNumberBtn" class="copy-payment-number">নম্বর কপি করুন</button>
        <p class="payment-info-instructions">${escapeHTML(instructions || "উপরের নম্বরে টাকা পাঠিয়ে নিচের ফর্ম পূরণ করুন।")}</p>
    `;

    const copyButton = document.getElementById("copyPaymentNumberBtn");

    if (copyButton) {
        copyButton.onclick = async () => {
            try {
                await navigator.clipboard.writeText(accountNumber);
                copyButton.textContent = "কপি হয়েছে ✓";
            } catch {
                alert("Payment number: " + accountNumber);
            }
        };
    }
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

async function loadPaymentSettings() {
    const methodSelect = document.getElementById("depositMethod");
    const messageElement = document.getElementById("depositMessage");

    if (!methodSelect) return;

    methodSelect.disabled = true;
    methodSelect.innerHTML = '<option value="">পেমেন্ট মেথড লোড হচ্ছে...</option>';

    try {
        const response = await fetch(`${API_URL}/api/payment-settings`, {
            method: "GET",
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || result.success === false) {
            throw new Error(result.message || "Payment settings could not be loaded.");
        }

        const allowed = ["bKash", "Nagad", "Rocket"];

        availablePaymentMethods = getPaymentSettingsRows(result)
            .map(item => ({
                method: String(item.method || item.name || ""),
                account_number: item.account_number || "",
                instructions: item.instructions || "",
                enabled: item.enabled !== false
            }))
            .filter(item => allowed.includes(item.method) && item.enabled);

        methodSelect.innerHTML = '<option value="">Select Method</option>';

        availablePaymentMethods.forEach(item => {
            const option = document.createElement("option");
            option.value = item.method;
            option.textContent = item.method;
            methodSelect.appendChild(option);
        });

        if (availablePaymentMethods.length === 0) {
            methodSelect.innerHTML = '<option value="">No payment method available</option>';
            setMessage(messageElement, "বর্তমানে কোনো Deposit Method চালু নেই। পরে আবার চেষ্টা করুন।", true);
        } else {
            setMessage(messageElement, "");
        }

        showPaymentInfo(methodSelect.value);

    } catch (error) {
        console.error("Payment settings error:", error);

        methodSelect.innerHTML = '<option value="">পেমেন্ট মেথড লোড হয়নি</option>';

        setMessage(messageElement, "পেমেন্ট তথ্য লোড করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।", true);

        const infoBox = document.getElementById("paymentInstructions");

        if (infoBox) {
            infoBox.innerHTML = '<p class="payment-info-warning">সার্ভার থেকে পেমেন্ট তথ্য পাওয়া যায়নি। অনুগ্রহ করে পরে আবার চেষ্টা করুন।</p>';
        }

    } finally {
        methodSelect.disabled = false;
    }
}

// ================= TRANSACTION HISTORY =================

function transactionTypeLabel(type) {
    const labels = {
        deposit: "Deposit / টাকা জমা",
        withdraw: "Withdraw / টাকা উত্তোলন",
        earning: "Task Earning / কাজের আয়",
        referral: "Referral Reward / রেফারেল আয়"
    };

    return labels[type] || "Transaction";
}

function transactionStatusLabel(status) {
    const labels = {
        pending: "অপেক্ষমাণ",
        approved: "অনুমোদিত",
        rejected: "বাতিল",
        completed: "সম্পন্ন"
    };

    return labels[status] || status || "অজানা";
}

async function loadTransactionHistory() {
    const list = document.getElementById("transactionList");

    if (!list) return;

    if (!tg || !tg.initData) {
        list.innerHTML = '<p class="payment-info-warning">Transaction History দেখতে Telegram থেকে অ্যাপটি খুলুন।</p>';
        return;
    }

    if (!isAuthenticated) {
        list.innerHTML = "<p>Login verification চলছে। একটু অপেক্ষা করুন...</p>";
        return;
    }

    list.innerHTML = "<p>লেনদেনের তথ্য লোড হচ্ছে...</p>";

    try {
        const response = await fetch(`${API_URL}/api/transactions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ initData: tg.initData }),
            cache: "no-store"
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "লেনদেনের তথ্য লোড করা যায়নি।");
        }

        const transactions = Array.isArray(result.transactions) ? result.transactions : [];

        if (transactions.length === 0) {
            list.innerHTML = '<div class="task-card"><p>এখনো কোনো লেনদেন পাওয়া যায়নি।</p></div>';
            return;
        }

        list.innerHTML = transactions.map(item => {
            const amount = formatMoney(item.amount);

            const date = item.created_at
                ? new Date(item.created_at).toLocaleString("bn-BD", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit"
                })
                : "তারিখ পাওয়া যায়নি";

            const method = item.payment_method
                ? `<p>মেথড: ${escapeHTML(item.payment_method)}</p>`
                : "";

            const reference = item.reference_id
                ? `<p>রেফারেন্স: ${escapeHTML(item.reference_id)}</p>`
                : "";

            return `
                <div class="task-card transaction-card">
                    <div class="transaction-heading">
                        <strong>${escapeHTML(transactionTypeLabel(item.transaction_type))}</strong>
                        <strong>৳${escapeHTML(amount)}</strong>
                    </div>
                    <p>স্ট্যাটাস: ${escapeHTML(transactionStatusLabel(item.status))}</p>
                    ${method}
                    ${reference}
                    <small>${escapeHTML(date)}</small>
                </div>
            `;
        }).join("");

    } catch (error) {
        console.error("Transaction history error:", error);

        list.innerHTML = `
            <div class="task-card">
                <p class="payment-info-warning">${escapeHTML(error.message || "লেনদেনের তথ্য লোড করা যায়নি।")}</p>
                <button type="button" id="retryHistoryBtn">আবার চেষ্টা করুন</button>
            </div>
        `;

        const retryButton = document.getElementById("retryHistoryBtn");

        if (retryButton) {
            retryButton.onclick = loadTransactionHistory;
        }
    }
}

// ================= PAGE NAVIGATION =================

const pages = document.querySelectorAll(".page");

function showPage(pageId) {
    pages.forEach(page => {
        page.style.display = "none";
    });

    const page = document.getElementById(pageId);

    if (page) page.style.display = "block";

    if (pageId === "depositPage") loadPaymentSettings();
    if (pageId === "historyPage") loadTransactionHistory();
    if (pageId === "referPage") loadReferralDetails();
    if (pageId === "primeJobPage") loadPrimeData();

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function showDashboard() {
    showPage("dashboardPage");
}

// Dashboard Menu
document.getElementById("primeJobBtn").onclick = () => showPage("primeJobPage");
document.getElementById("microjobBtn").onclick = () => showPage("microjobPage");
document.getElementById("freeJobBtn").onclick = () => showPage("freeJobPage");
document.getElementById("depositBtn").onclick = () => showPage("depositPage");
document.getElementById("withdrawBtn").onclick = () => showPage("withdrawPage");
document.getElementById("referBtn").onclick = () => showPage("referPage");
document.getElementById("historyBtn").onclick = () => showPage("historyPage");

// Bottom Navigation
document.getElementById("homeNav").onclick = showDashboard;
document.getElementById("jobsNav").onclick = () => showPage("freeJobPage");
document.getElementById("walletNav").onclick = () => showPage("withdrawPage");
document.getElementById("profileNav").onclick = () => showPage("profilePage");

// Back Buttons
document.querySelectorAll(".backBtn").forEach(button => {
    button.onclick = showDashboard;
});

// Notifications
document.getElementById("notificationBtn").onclick = () => {
    alert("No new notifications.");
};

// Deposit method change
document.getElementById("depositMethod").addEventListener("change", event => {
    showPaymentInfo(event.target.value);
});

// ================= DEPOSIT FORM =================

document.getElementById("depositForm").onsubmit = async function(event) {
    event.preventDefault();

    const messageElement = document.getElementById("depositMessage");
    const submitButton = document.getElementById("depositSubmitBtn");

    if (!tg || !tg.initData) {
        setMessage(messageElement, "Please open the app from Telegram.", true);
        return;
    }

    if (!isAuthenticated || !user) {
        setMessage(messageElement, "Please wait. Login verification is in progress.", true);
        return;
    }

    const method = document.getElementById("depositMethod").value;
    const amount = Number(document.getElementById("depositAmount").value);
    const accountNumber = document.getElementById("depositAccountNumber").value.trim();
    const transactionId = document.getElementById("depositTransactionId").value.trim();

    const selectedMethod = availablePaymentMethods.find(item => item.method === method);

    if (!selectedMethod || !String(selectedMethod.account_number || "").trim()) {
        setMessage(messageElement, "এই পেমেন্ট মেথডের নম্বর সেট করা হয়নি অথবা মেথডটি বন্ধ আছে।", true);
        return;
    }

    if (
        !method ||
        !Number.isFinite(amount) ||
        amount < 1 ||
        amount > 1000000 ||
        Math.round(amount * 100) !== amount * 100 ||
        accountNumber.length < 5 ||
        transactionId.length < 4
    ) {
        setMessage(messageElement, "Please enter valid deposit details.", true);
        return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";

    setMessage(messageElement, "");

    try {
        const response = await fetch(`${API_URL}/api/deposit`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                initData: tg.initData,
                amount,
                payment_method: method,
                account_number: accountNumber,
                reference_id: transactionId
            })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Deposit request failed.");
        }

        setMessage(messageElement, "Deposit request submitted successfully! Status: Pending Approval.");

        this.reset();
        showPaymentInfo("");

        if (tg.HapticFeedback) {
            tg.HapticFeedback.notificationOccurred("success");
        }

        alert(
            "Deposit request submitted successfully!\n\n" +
            "Amount: ৳" + formatMoney(result.transaction?.amount ?? amount) +
            "\nMethod: " + (result.transaction?.payment_method || method) +
            "\nStatus: Pending Approval\n\nAdmin will review your payment."
        );

    } catch (error) {
        console.error("Deposit error:", error);

        setMessage(messageElement, error.message || "Deposit request failed.", true);

        if (tg?.HapticFeedback) {
            tg.HapticFeedback.notificationOccurred("error");
        }

    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Submit Deposit";
    }
};

// ================= WITHDRAWAL FORM =================

document.getElementById("withdrawForm").onsubmit = async function(event) {
    event.preventDefault();

    const messageElement = document.getElementById("withdrawMessage");
    const submitButton = document.getElementById("withdrawSubmitBtn");

    if (!tg || !tg.initData) {
        setMessage(messageElement, "Telegram থেকে অ্যাপটি খুলুন।", true);
        return;
    }

    if (!isAuthenticated || !user) {
        setMessage(messageElement, "Login verification চলছে। একটু অপেক্ষা করুন।", true);
        return;
    }

    const method = document.getElementById("withdrawMethod").value;
    const account = document.getElementById("withdrawAccount").value.trim();
    const amount = Number(document.getElementById("withdrawAmount").value);

    if (!["bKash", "Nagad", "Rocket"].includes(method)) {
        setMessage(messageElement, "সঠিক Payment Method নির্বাচন করুন।", true);
        return;
    }

    if (
        !Number.isFinite(amount) ||
        amount < 1 ||
        amount > 1000000 ||
        Math.round(amount * 100) !== amount * 100 ||
        account.length < 5 ||
        account.length > 100
    ) {
        setMessage(messageElement, "সঠিক Account Number এবং Amount দিন।", true);
        return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";

    setMessage(messageElement, "");

    try {
        const response = await fetch(`${API_URL}/api/withdraw`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                initData: tg.initData,
                amount,
                payment_method: method,
                account_number: account
            })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Withdrawal request failed.");
        }

        if (result.wallet) {
            updateWallet(result.wallet);
        }

        setMessage(
            messageElement,
            "Withdrawal Request সফলভাবে জমা হয়েছে। Admin যাচাই করার পর পেমেন্ট সম্পন্ন হবে।"
        );

        const transaction = result.transaction || {};

        this.reset();

        if (tg?.HapticFeedback) {
            tg.HapticFeedback.notificationOccurred("success");
        }

        alert(
            "Withdrawal request submitted!\n\n" +
            "Amount: ৳" + formatMoney(transaction.amount ?? amount) +
            "\nMethod: " + (transaction.payment_method || method) +
            "\nStatus: Pending Approval\n\n" +
            "Admin review করার পর পেমেন্ট সম্পন্ন হবে।"
        );

    } catch (error) {
        console.error("Withdrawal error:", error);

        setMessage(messageElement, error.message || "Withdrawal request failed.", true);

        if (tg?.HapticFeedback) {
            tg.HapticFeedback.notificationOccurred("error");
        }

    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Submit Withdrawal";
    }
};

// ================= REFERRAL BUTTONS =================

document.getElementById("copyReferralBtn").onclick = async () => {
    if (!referralLink) {
        await loadReferralDetails();
    }

    if (!referralLink) {
        alert("Referral link এখনো পাওয়া যায়নি। আবার চেষ্টা করুন।");
        return;
    }

    try {
        await navigator.clipboard.writeText(referralLink);
        alert("Referral link copied successfully!");

    } catch {
        alert("Your referral link:\n" + referralLink);
    }
};

document.getElementById("shareReferralBtn").onclick = async () => {
    if (!referralLink) {
        await loadReferralDetails();
    }

    if (!referralLink) {
        alert("Referral link এখনো পাওয়া যায়নি। আবার চেষ্টা করুন।");
        return;
    }

    const message = "Join ESY EARN BD using my referral link!";

    const shareURL =
        "https://t.me/share/url?url=" +
        encodeURIComponent(referralLink) +
        "&text=" +
        encodeURIComponent(message);

    if (tg) {
        tg.openTelegramLink(shareURL);
    } else {
        window.open(shareURL, "_blank");
    }
};

// ================= PRIME JOB PACKAGE SYSTEM =================

(function initPrimeJobSystem() {

    const primePage = document.getElementById("primeJobPage");

    if (!primePage) return;

    // Prime Job design
    const primeStyles = document.createElement("style");

    primeStyles.textContent = `
        #primeJobPage .prime-intro {
            color:#9bb9ad;
            line-height:1.6;
            margin-bottom:18px;
        }

        #primeJobPage .prime-wallet {
            padding:16px 18px;
            margin:16px 0;
            border-radius:16px;
            background:linear-gradient(135deg,#124b35,#0c2b20);
            border:1px solid #327b58;
            color:#eafff4;
        }

        #primeJobPage .prime-wallet strong {
            display:block;
            font-size:25px;
            margin-top:5px;
            color:#72e5ae;
        }

        #primeJobPage .prime-section-title {
            margin:24px 0 12px;
            font-size:19px;
        }

        #primeJobPage .prime-package-grid {
            display:grid;
            grid-template-columns:1fr;
            gap:14px;
            margin-bottom:20px;
        }

        #primeJobPage .prime-package {
            padding:18px;
            border-radius:17px;
            border:1px solid #876f3c;
            background:linear-gradient(145deg,#153c2d,#0c241b);
            box-shadow:0 8px 22px #0003;
            color:#effff6;
        }

        #primeJobPage .prime-package h3 {
            color:#ffe0a0;
            margin:0 0 12px;
        }

        #primeJobPage .prime-package .prime-price {
            font-size:24px;
            font-weight:800;
            margin:8px 0;
        }

        #primeJobPage .prime-package .prime-reward {
            color:#70e2aa;
            font-weight:700;
            margin:8px 0 14px;
        }

        #primeJobPage .prime-package p {
            color:#a9c6b8;
            margin:7px 0;
            line-height:1.5;
        }

        #primeJobPage .prime-package button {
            width:100%;
            border:0;
            border-radius:11px;
            padding:13px;
            color:white;
            font-weight:800;
            background:linear-gradient(100deg,#18b77b,#08794e);
        }

        #primeJobPage .prime-package button.claim {
            background:linear-gradient(100deg,#c99a3b,#927027);
        }

        #primeJobPage .prime-package button:disabled {
            opacity:.55;
        }

        #primeJobPage .prime-tag {
            display:inline-block;
            padding:5px 9px;
            border-radius:20px;
            background:#164c35;
            color:#8ff0b8;
            font-size:11px;
            margin-bottom:10px;
        }

        #primeJobPage .prime-message {
            min-height:20px;
            margin:10px 0;
            color:#80e8b2;
            line-height:1.5;
        }

        #primeJobPage .prime-empty {
            padding:17px;
            border:1px dashed #416b55;
            border-radius:13px;
            color:#a9c6b8;
        }

        #primeJobPage .prime-purchase-card {
            padding:16px;
            margin:12px 0;
            border-radius:15px;
            border:1px solid #32674d;
            background:#102c21;
        }

        #primeJobPage .prime-purchase-card h4 {
            margin:0 0 9px;
            color:#ffe0a0;
        }

        #primeJobPage .prime-purchase-card p {
            margin:7px 0;
            color:#b8d1c4;
        }

        #primeJobPage .prime-purchase-card button {
            margin-top:9px;
            width:100%;
        }

        @media(min-width:600px) {
            #primeJobPage .prime-package-grid {
                grid-template-columns:repeat(2,minmax(0,1fr));
            }
        }
    `;

    document.head.appendChild(primeStyles);

    // Replace old demo tasks with real Prime package area
    primePage.innerHTML = `
        <h2>প্রাইম কাজ 👑</h2>

        <p class="prime-intro">
            Prime Job — Admin-এর তৈরি প্যাকেজ কিনে ৩০ দিন পর্যন্ত Daily Claim করতে পারবে।
        </p>

        <div class="prime-wallet">
            <span>তোমার বর্তমান Wallet Balance</span>
            <strong>৳ <span id="primeWalletBalance">0.00</span></strong>
        </div>

        <div id="primeMessage"
             class="prime-message"
             role="status"
             aria-live="polite"></div>

        <h3 class="prime-section-title">
            ✨ Available Prime Packages
        </h3>

        <div id="primeAvailablePackages" class="prime-package-grid">
            <div class="prime-empty">Prime Packages লোড হচ্ছে...</div>
        </div>

        <h3 class="prime-section-title">
            👑 My Active / Purchased Packages
        </h3>

        <div id="primeMyPackages">
            <div class="prime-empty">তোমার Package-এর তথ্য লোড হচ্ছে...</div>
        </div>

        <button class="backBtn" id="primeBackBtn">
            ← Back to Dashboard
        </button>
    `;

    function primeMessage(message, isError = false) {
        const box = document.getElementById("primeMessage");

        if (!box) return;

        box.textContent = message;
        box.style.color = isError ? "#ff9999" : "#80e8b2";
    }

    async function primeRequest(path, body = {}) {
        const response = await fetch(API_URL + path, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                initData: tg?.initData || "",
                ...body
            }),
            cache: "no-store"
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Request failed. Please try again.");
        }

        return result;
    }

    // Show packages created by Admin
    function renderAvailablePackages(packages) {
        const holder = document.getElementById("primeAvailablePackages");

        if (!holder) return;

        if (!packages.length) {
            holder.innerHTML = `
                <div class="prime-empty">
                    এখন কোনো Active Prime Package নেই। পরে আবার দেখুন।
                </div>
            `;
            return;
        }

        holder.innerHTML = packages.map(item => `
            <article class="prime-package">

                <span class="prime-tag">✦ PRIME PACKAGE</span>

                <h3>${escapeHTML(item.name)}</h3>

                <div class="prime-price">
                    ৳${formatMoney(item.price)}
                </div>

                <p>
                    Package Duration:
                    ${Number(item.duration_days || 30)} Days
                </p>

                <div class="prime-reward">
                    Daily Reward:
                    ৳${formatMoney(item.daily_reward)}
                </div>

                <button type="button"
                    data-prime-buy="${escapeHTML(item.id)}">
                    Buy Package
                </button>

            </article>
        `).join("");
    }

    // Show user's purchased packages
    function renderMyPackages(purchases) {
        const holder = document.getElementById("primeMyPackages");

        if (!holder) return;

        if (!purchases.length) {
            holder.innerHTML = `
                <div class="prime-empty">
                    তুমি এখনো কোনো Prime Package কিনোনি।
                </div>
            `;
            return;
        }

        holder.innerHTML = purchases.map(item => {

            const active = item.is_active === true;
            const claimed = item.claimed_today === true;

            const expires = item.expires_at
                ? new Date(item.expires_at).toLocaleString("bn-BD")
                : "—";

            const status = active ? "ACTIVE" : "EXPIRED";

            let button = "";

            if (active && !claimed) {
                button = `
                    <button type="button"
                        class="claim"
                        data-prime-claim="${escapeHTML(item.id)}">
                        🎁 Claim Today's Reward —
                        ৳${formatMoney(item.daily_reward)}
                    </button>
                `;
            } else if (active && claimed) {
                button = `
                    <button type="button" disabled>
                        আজকের Reward Claim করা হয়েছে ✓
                    </button>
                `;
            } else {
                button = `
                    <button type="button" disabled>
                        Package Expired
                    </button>
                `;
            }

            return `
                <article class="prime-purchase-card">

                    <span class="prime-tag">${status}</span>

                    <h4>
                        ${escapeHTML(item.package_name || "Prime Package")}
                    </h4>

                    <p>
                        কেনার দাম:
                        ৳${formatMoney(item.price_paid)}
                    </p>

                    <p>
                        Daily Reward:
                        ৳${formatMoney(item.daily_reward)}
                    </p>

                    <p>
                        মেয়াদ শেষ:
                        ${escapeHTML(expires)}
                    </p>

                    ${button}

                </article>
            `;

        }).join("");
    }

    // Load package data from backend
    async function loadPrimeData() {
        const available = document.getElementById("primeAvailablePackages");
        const mine = document.getElementById("primeMyPackages");

        if (!tg?.initData) {
            if (available) {
                available.innerHTML = `
                    <div class="prime-empty">
                        Prime Job দেখতে Telegram Mini App থেকে খুলুন।
                    </div>
                `;
            }
            return;
        }

        if (!isAuthenticated) {
            if (available) {
                available.innerHTML = `
                    <div class="prime-empty">
                        Login verification চলছে। একটু অপেক্ষা করুন...
                    </div>
                `;
            }
            return;
        }

        if (available) {
            available.innerHTML = `
                <div class="prime-empty">Packages লোড হচ্ছে...</div>
            `;
        }

        try {
            const result = await primeRequest("/api/prime/data");

            const balance = Number(result.wallet?.balance || 0);

            const balanceEl = document.getElementById("primeWalletBalance");

            if (balanceEl) {
                balanceEl.textContent = formatMoney(balance);
            }

            if (result.wallet) {
                updateWallet(result.wallet);
            }

            renderAvailablePackages(
                Array.isArray(result.packages) ? result.packages : []
            );

            renderMyPackages(
                Array.isArray(result.purchases) ? result.purchases : []
            );

            primeMessage("");

        } catch (error) {
            if (available) {
                available.innerHTML = `
                    <div class="prime-empty">
                        Prime Packages লোড করা যায়নি। আবার চেষ্টা করুন।
                    </div>
                `;
            }

            if (mine) mine.innerHTML = "";

            primeMessage(error.message, true);
        }
    }

    // Purchase package
    async function buyPrimePackage(packageId, button) {

        if (!isAuthenticated || !tg?.initData) {
            primeMessage(
                "Telegram Login সম্পন্ন হয়নি। Mini App আবার খুলুন।",
                true
            );
            return;
        }

        if (!confirm(
            "এই Prime Package কিনতে Wallet থেকে টাকা কাটা হবে। নিশ্চিত?"
        )) {
            return;
        }

        button.disabled = true;
        button.textContent = "Processing...";

        try {
            const result = await primeRequest(
                "/api/prime/purchase",
                { package_id: packageId }
            );

            if (result.wallet) {
                updateWallet(result.wallet);
            }

            primeMessage(
                result.message || "Prime Package সফলভাবে Active হয়েছে।"
            );

            if (tg.HapticFeedback) {
                tg.HapticFeedback.notificationOccurred("success");
            }

            await loadPrimeData();

        } catch (error) {
            primeMessage(error.message, true);

            button.disabled = false;
            button.textContent = "Buy Package";

            if (tg?.HapticFeedback) {
                tg.HapticFeedback.notificationOccurred("error");
            }
        }
    }

    // Daily Claim
    async function claimPrimeReward(purchaseId, button) {

        if (!isAuthenticated || !tg?.initData) {
            primeMessage(
                "Telegram Login সম্পন্ন হয়নি। Mini App আবার খুলুন।",
                true
            );
            return;
        }

        button.disabled = true;
        button.textContent = "Claiming...";

        try {
            const result = await primeRequest(
                "/api/prime/claim",
                { user_package_id: purchaseId }
            );

            if (result.wallet) {
                updateWallet(result.wallet);
            }

            primeMessage(
                result.message || "আজকের Daily Reward Wallet-এ যোগ হয়েছে।"
            );

            if (tg.HapticFeedback) {
                tg.HapticFeedback.notificationOccurred("success");
            }

            await loadPrimeData();

        } catch (error) {
            primeMessage(error.message, true);

            button.disabled = false;
            button.textContent = "🎁 Claim Today's Reward";

            if (tg?.HapticFeedback) {
                tg.HapticFeedback.notificationOccurred("error");
            }
        }
    }

    // Buy button events
    document.getElementById("primeAvailablePackages")
        .addEventListener("click", event => {

            const button = event.target.closest("[data-prime-buy]");

            if (button) {
                buyPrimePackage(
                    button.dataset.primeBuy,
                    button
                );
            }
        });

    // Claim button events
    document.getElementById("primeMyPackages")
        .addEventListener("click", event => {

            const button = event.target.closest("[data-prime-claim]");

            if (button) {
                claimPrimeReward(
                    button.dataset.primeClaim,
                    button
                );
            }
        });

    // Prime menu
    document.getElementById("primeJobBtn").onclick = () => {
        showPage("primeJobPage");
        loadPrimeData();
    };

    // Back button
    document.getElementById("primeBackBtn").onclick = showDashboard;

    // Make loader available to page navigation
    window.loadPrimeData = loadPrimeData;

})();

// ================= DEMO TASK BUTTONS =================

[
    "microTaskOneBtn",
    "microTaskTwoBtn",
    "freeTaskOneBtn",
    "freeTaskTwoBtn"
].forEach(id => {

    const button = document.getElementById(id);

    if (button) {
        button.onclick = () => {
            alert(
                "Task details and submission system will be connected with the backend later."
            );
        };
    }
});

// ================= INITIAL STARTUP =================

showDashboard();
loadPaymentSettings();
authenticateTelegram();

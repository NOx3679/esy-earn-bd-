const express = require("express");
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");
const { Telegraf, Markup } = require("telegraf");

const app = express();
app.use(express.json({ limit: "20kb" }));

const PORT = process.env.PORT || 3000;
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const ADMIN_BOT_TOKEN = process.env.ADMIN_BOT_TOKEN;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_SESSION_SECRET = process.env.ADMIN_SESSION_SECRET;
const ADMIN_TELEGRAM_ID = Number(process.env.ADMIN_TELEGRAM_ID || "8650837438");
const FRONTEND_ORIGIN = "https://nox3679.github.io";
const PAYMENT_METHODS = ["bKash", "Nagad", "Rocket"];
const TELEGRAM_BOT_USERNAME = "EsyEarnBD_bot";
const MINI_APP_URL = "https://nox3679.github.io/esy-earn-bd-/";

const supabase =
  process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)
    : null;

app.use((req, res, next) => {
  if (req.headers.origin === FRONTEND_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", FRONTEND_ORIGIN);
  }
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

function verifyTelegramData(initData) {
  if (!BOT_TOKEN || typeof initData !== "string" || initData.length > 16000) return null;

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");

  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) return null;

  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = crypto
    .createHmac("sha256", "WebAppData")
    .update(BOT_TOKEN)
    .digest();

  const calculatedHash = crypto
    .createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest();

  const receivedBuffer = Buffer.from(receivedHash, "hex");

  if (
    receivedBuffer.length !== calculatedHash.length ||
    !crypto.timingSafeEqual(receivedBuffer, calculatedHash)
  ) return null;

  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);

  if (!Number.isFinite(authDate) || authDate > now + 60 || now - authDate > 86400) {
    return null;
  }

  try {
    const user = JSON.parse(params.get("user") || "null");
    return user && Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}

async function isAdmin(telegramId) {
  if (!supabase) return false;

  const { data, error } = await supabase
    .from("admin_users")
    .select("telegram_id")
    .eq("telegram_id", telegramId)
    .eq("role", "admin")
    .maybeSingle();

  if (error) console.error("Admin check:", error.message);
  return Boolean(data);
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));

  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function signSession(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");

  const sig = crypto
    .createHmac("sha256", ADMIN_SESSION_SECRET)
    .update(body)
    .digest("base64url");

  return `${body}.${sig}`;
}

function verifySession(token) {
  if (!ADMIN_SESSION_SECRET || typeof token !== "string") return false;

  const parts = token.split(".");
  if (parts.length !== 2) return false;

  const expected = crypto
    .createHmac("sha256", ADMIN_SESSION_SECRET)
    .update(parts[0])
    .digest("base64url");

  if (!safeEqual(parts[1], expected)) return false;

  try {
    const payload = JSON.parse(
      Buffer.from(parts[0], "base64url").toString("utf8")
    );

    return payload.admin === true &&
      Number(payload.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

const loginAttempts = new Map();

function adminAuth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");

  if (!verifySession(token)) {
    return res.status(401).json({
      success: false,
      message: "Session expired. Please login again."
    });
  }

  next();
}

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "ESY EARN BD Backend is running!"
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    databaseConfigured: Boolean(supabase),
    telegramConfigured: Boolean(BOT_TOKEN),
    adminConfigured: Boolean(
      ADMIN_PASSWORD &&
      ADMIN_SESSION_SECRET &&
      ADMIN_SESSION_SECRET.length >= 32
    )
  });
});

// Payment settings
app.get("/api/payment-settings", async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const { data, error } = await supabase
      .from("payment_settings")
      .select("method,account_number,instructions,enabled")
      .eq("enabled", true)
      .order("method");

    if (error) throw error;

    res.json({ success: true, methods: data || [] });
  } catch (error) {
    console.error("Public payment settings:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load payment settings."
    });
  }
});

app.get("/api/admin/payment-settings", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const { data, error } = await supabase
      .from("payment_settings")
      .select("method,account_number,instructions,enabled");

    if (error) throw error;

    const byMethod = new Map((data || []).map(x => [x.method, x]));

    const methods = PAYMENT_METHODS.map(method =>
      byMethod.get(method) || {
        method,
        account_number: "",
        instructions: "Send Money করুন",
        enabled: true
      }
    );

    res.json({ success: true, methods });
  } catch (error) {
    console.error("Admin payment settings:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load payment settings."
    });
  }
});

app.post("/api/admin/payment-settings", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    if (
      !Number.isSafeInteger(ADMIN_TELEGRAM_ID) ||
      !(await isAdmin(ADMIN_TELEGRAM_ID))
    ) {
      return res.status(403).json({
        success: false,
        message: "Configured admin ID is not authorized."
      });
    }

    const method = String(req.body?.method || "");
    const account_number = String(req.body?.account_number || "").trim();
    const instructions = String(req.body?.instructions || "").trim();
    const enabled = req.body?.enabled;

    if (
      !PAYMENT_METHODS.includes(method) ||
      account_number.length > 30 ||
      instructions.length > 500 ||
      typeof enabled !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment settings."
      });
    }

    const { data, error } = await supabase
      .from("payment_settings")
      .upsert({
        method,
        account_number,
        instructions,
        enabled,
        updated_at: new Date().toISOString()
      }, { onConflict: "method" })
      .select("method,account_number,instructions,enabled")
      .single();

    if (error) throw error;

    res.json({ success: true, method: data });
  } catch (error) {
    console.error("Save payment settings:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not save payment settings."
    });
  }
});

// Referral information
app.post("/api/referrals/me", async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const user = verifyTelegramData(req.body?.initData);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired Telegram login."
      });
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("referral_code")
      .eq("telegram_id", user.id)
      .single();

    if (profileError) throw profileError;

    const { data: records, error: recordsError } = await supabase
      .from("referral_records")
      .select("reward_amount,reward_status")
      .eq("referrer_user_id", user.id);

    if (recordsError) throw recordsError;

    const rows = records || [];

    const earnings = rows
      .filter(x => x.reward_status === "paid")
      .reduce((sum, x) => sum + Number(x.reward_amount || 0), 0);

    res.json({
      success: true,
      referralCode: profile.referral_code,
      referralLink: `https://t.me/${TELEGRAM_BOT_USERNAME}?start=ref_${profile.referral_code}`,
      totalInvited: rows.length,
      successfulReferrals: rows.length,
      referralEarnings: earnings
    });
  } catch (error) {
    console.error("Referral details:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load referral details."
    });
  }
});

// Admin referral settings
app.get("/api/admin/referral-settings", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    if (
      !Number.isSafeInteger(ADMIN_TELEGRAM_ID) ||
      !(await isAdmin(ADMIN_TELEGRAM_ID))
    ) {
      return res.status(403).json({
        success: false,
        message: "Configured admin ID is not authorized."
      });
    }

    const { data, error } = await supabase
      .from("referral_settings")
      .select("reward_amount,enabled")
      .eq("id", true)
      .single();

    if (error) throw error;

    res.json({ success: true, settings: data });
  } catch (error) {
    console.error("Referral settings:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load referral settings."
    });
  }
});

app.post("/api/admin/referral-settings", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    if (
      !Number.isSafeInteger(ADMIN_TELEGRAM_ID) ||
      !(await isAdmin(ADMIN_TELEGRAM_ID))
    ) {
      return res.status(403).json({
        success: false,
        message: "Configured admin ID is not authorized."
      });
    }

    const rewardAmount = Number(req.body?.reward_amount);
    const enabled = req.body?.enabled;

    if (
      !Number.isFinite(rewardAmount) ||
      rewardAmount < 0 ||
      rewardAmount > 100000 ||
      Math.round(rewardAmount * 100) !== rewardAmount * 100 ||
      typeof enabled !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid referral settings."
      });
    }

    const { data, error } = await supabase
      .from("referral_settings")
      .upsert({
        id: true,
        reward_amount: rewardAmount.toFixed(2),
        enabled,
        updated_at: new Date().toISOString()
      }, { onConflict: "id" })
      .select("reward_amount,enabled")
      .single();

    if (error) throw error;

    res.json({ success: true, settings: data });
  } catch (error) {
    console.error("Save referral settings:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not save referral settings."
    });
  }
});

// Telegram authentication
app.post("/api/auth/telegram", async (req, res) => {
  try {
    const user = verifyTelegramData(req.body?.initData);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired Telegram login."
      });
    }

    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const { error: profileError } = await supabase
      .from("profiles")
      .upsert({
        telegram_id: user.id,
        username: user.username || null,
        first_name: user.first_name || null,
        last_name: user.last_name || null
      }, { onConflict: "telegram_id" });

    if (profileError) throw profileError;

    const { error: walletCreateError } = await supabase
      .from("wallets")
      .upsert(
        { user_id: user.id },
        { onConflict: "user_id", ignoreDuplicates: true }
      );

    if (walletCreateError) throw walletCreateError;

    const { data: wallet, error: walletError } = await supabase
      .from("wallets")
      .select("balance,total_earnings")
      .eq("user_id", user.id)
      .single();

    if (walletError) throw walletError;

    const { data: attribution, error: attributionError } = await supabase
      .from("referral_attributions")
      .select("referrer_id")
      .eq("new_user_id", user.id)
      .maybeSingle();

    if (attributionError) throw attributionError;

    if (attribution) {
      const { error: referralError } = await supabase.rpc("register_referral", {
        p_referrer_id: attribution.referrer_id,
        p_referred_id: user.id
      });

      if (referralError) {
        console.error("Referral registration:", referralError.message);
      } else {
        const { error: cleanupError } = await supabase
          .from("referral_attributions")
          .delete()
          .eq("new_user_id", user.id);

        if (cleanupError) {
          console.error("Referral attribution cleanup:", cleanupError.message);
        }
      }
    }

    res.json({
      success: true,
      message: "Telegram user verified.",
      user: {
        id: user.id,
        first_name: user.first_name || null,
        last_name: user.last_name || null,
        username: user.username || null,
        photo_url: user.photo_url || null
      },
      wallet: {
        balance: wallet.balance,
        total_earnings: wallet.total_earnings
      }
    });
  } catch (error) {
    console.error("Telegram authentication:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not authenticate user."
    });
  }
});

// Transaction history
app.post("/api/transactions", async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const user = verifyTelegramData(req.body?.initData);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired Telegram login."
      });
    }

    const { data, error } = await supabase
      .from("transactions")
      .select("id,transaction_type,amount,payment_method,reference_id,status,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) throw error;

    res.json({
      success: true,
      transactions: data || []
    });
  } catch (error) {
    console.error("Transaction history:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load transaction history."
    });
  }
});

// Deposit request
app.post("/api/deposit", async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const user = verifyTelegramData(req.body?.initData);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired Telegram login."
      });
    }

    const amount = Number(req.body?.amount);
    const paymentMethod = String(req.body?.payment_method || "").trim();
    const accountNumber = String(req.body?.account_number || "").trim();
    const referenceId = String(req.body?.reference_id || "").trim();

    if (
      !Number.isFinite(amount) ||
      amount < 1 ||
      amount > 1000000 ||
      Math.round(amount * 100) !== amount * 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid deposit amount."
      });
    }

    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment method."
      });
    }

    if (
      accountNumber.length < 5 ||
      accountNumber.length > 100 ||
      referenceId.length < 4 ||
      referenceId.length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment details."
      });
    }

    const { data: setting, error: settingError } = await supabase
      .from("payment_settings")
      .select("enabled")
      .eq("method", paymentMethod)
      .maybeSingle();

    if (settingError) throw settingError;

    if (!setting || !setting.enabled) {
      return res.status(400).json({
        success: false,
        message: "This payment method is currently unavailable."
      });
    }

    const { data, error } = await supabase
      .from("transactions")
      .insert({
        user_id: user.id,
        transaction_type: "deposit",
        amount: amount.toFixed(2),
        payment_method: paymentMethod,
        account_number: accountNumber,
        reference_id: referenceId,
        status: "pending"
      })
      .select("id,amount,payment_method,status,created_at")
      .single();

    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({
          success: false,
          message: "This transaction reference has already been used."
        });
      }
      throw error;
    }

    res.json({
      success: true,
      message: "Deposit request submitted for admin review.",
      transaction: data
    });
  } catch (error) {
    console.error("Deposit API:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not submit deposit request."
    });
  }
});

// Withdrawal request
app.post("/api/withdraw", async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const user = verifyTelegramData(req.body?.initData);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired Telegram login."
      });
    }

    const amount = Number(req.body?.amount);
    const paymentMethod = String(req.body?.payment_method || "").trim();
    const accountNumber = String(req.body?.account_number || "").trim();

    if (
      !Number.isFinite(amount) ||
      amount < 1 ||
      amount > 1000000 ||
      Math.round(amount * 100) !== amount * 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid withdrawal amount."
      });
    }

    if (!PAYMENT_METHODS.includes(paymentMethod)) {
      return res.status(400).json({
        success: false,
        message: "Choose bKash, Nagad or Rocket."
      });
    }

    if (accountNumber.length < 5 || accountNumber.length > 100) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid receiving account number."
      });
    }

    const { data, error } = await supabase.rpc("create_withdraw_request", {
      p_user_id: user.id,
      p_amount: amount,
      p_payment_method: paymentMethod,
      p_account_number: accountNumber
    });

    if (error) {
      const message = /insufficient wallet balance/i.test(error.message)
        ? "Insufficient wallet balance."
        : /invalid payment method/i.test(error.message)
          ? "Invalid payment method."
          : "Could not submit withdrawal request.";

      return res.status(400).json({
        success: false,
        message
      });
    }

    const { data: wallet, error: walletError } = await supabase
      .from("wallets")
      .select("balance,total_earnings")
      .eq("user_id", user.id)
      .single();

    if (walletError) throw walletError;

    res.json({
      success: true,
      message: "Withdrawal request submitted for admin review.",
      transaction: {
        id: data.transaction_id,
        amount,
        payment_method: paymentMethod,
        status: "pending"
      },
      wallet: {
        balance: wallet.balance,
        total_earnings: wallet.total_earnings
      }
    });
  } catch (error) {
    console.error("Withdraw API:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not submit withdrawal request."
    });
  }
});

// ==========================================
// PRIME JOB API
// ==========================================

function primeDhakaDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  const values = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return `${values.year}-${values.month}-${values.day}`;
}

async function primeAdminAllowed(res) {
  if (!Number.isSafeInteger(ADMIN_TELEGRAM_ID) ||
      !(await isAdmin(ADMIN_TELEGRAM_ID))) {
    res.status(403).json({
      success: false,
      message: "Configured admin ID is not authorized."
    });
    return false;
  }
  return true;
}

// User: get active packages, purchases, claims and wallet
app.post("/api/prime/data", async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ success: false, message: "Database is not configured." });

    const user = verifyTelegramData(req.body?.initData);
    if (!user) return res.status(401).json({ success: false, message: "Invalid or expired Telegram login." });

    const today = primeDhakaDate();
    const [packages, purchases, claims, wallet] = await Promise.all([
      supabase.from("prime_packages")
        .select("id,name,price,daily_reward,duration_days,is_active")
        .eq("is_active", true)
        .order("price"),
      supabase.from("user_prime_packages")
        .select("id,package_id,package_name,price_paid,daily_reward,starts_at,expires_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      supabase.from("prime_claims")
        .select("user_package_id,claim_date,reward_amount")
        .eq("user_id", user.id)
        .eq("claim_date", today),
      supabase.from("wallets")
        .select("balance,total_earnings")
        .eq("user_id", user.id)
        .single()
    ]);

    for (const result of [packages, purchases, claims, wallet]) {
      if (result.error) throw result.error;
    }

    const claimed = new Set((claims.data || []).map(x => x.user_package_id));
    const now = Date.now();

    const purchaseRows = (purchases.data || []).map(x => ({
      ...x,
      is_active: new Date(x.starts_at).getTime() <= now &&
        new Date(x.expires_at).getTime() > now,
      claimed_today: claimed.has(x.id)
    }));

    res.json({
      success: true,
      today,
      packages: packages.data || [],
      purchases: purchaseRows,
      wallet: wallet.data
    });
  } catch (error) {
    console.error("Prime data:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load Prime Job data."
    });
  }
});

// User: purchase package using wallet balance
app.post("/api/prime/purchase", async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ success: false, message: "Database is not configured." });

    const user = verifyTelegramData(req.body?.initData);
    if (!user) return res.status(401).json({ success: false, message: "Invalid or expired Telegram login." });

    const packageId = String(req.body?.package_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(packageId)) {
      return res.status(400).json({ success: false, message: "Invalid package." });
    }

    const { data, error } = await supabase.rpc("purchase_prime_package", {
      p_user_id: user.id,
      p_package_id: packageId
    });

   if (error) {
  console.error("Prime purchase RPC:", error.message);

  const message = /already purchased|duplicate key|already bought/i.test(error.message)
    ? "You have already purchased this package. Each package can only be purchased once."
    : /insufficient/i.test(error.message)
      ? "Insufficient wallet balance."
      : /not found|inactive/i.test(error.message)
        ? "This package is unavailable."
        : "Could not purchase this package.";

  return res.status(400).json({ success: false, message });
}
    const { data: wallet, error: walletError } = await supabase
      .from("wallets")
      .select("balance,total_earnings")
      .eq("user_id", user.id)
      .single();

    if (walletError) throw walletError;

    res.json({
      success: true,
      message: "Prime package activated successfully!",
      purchase: data,
      wallet
    });
  } catch (error) {
    console.error("Prime purchase:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not complete package purchase."
    });
  }
});

// User: claim daily reward
app.post("/api/prime/claim", async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ success: false, message: "Database is not configured." });

    const user = verifyTelegramData(req.body?.initData);
    if (!user) return res.status(401).json({ success: false, message: "Invalid or expired Telegram login." });

    const purchaseId = String(req.body?.user_package_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(purchaseId)) {
      return res.status(400).json({ success: false, message: "Invalid Prime package." });
    }

    const { data, error } = await supabase.rpc("claim_prime_package", {
      p_user_id: user.id,
      p_user_package_id: purchaseId
    });

    if (error) {
      console.error("Prime claim RPC:", error.message);
      const message = /already claimed|duplicate key/i.test(error.message)
        ? "You have already claimed this package today."
        : /expired|inactive/i.test(error.message)
          ? "This package has expired."
          : "Could not claim today's reward.";

      return res.status(400).json({ success: false, message });
    }

    const { data: wallet, error: walletError } = await supabase
      .from("wallets")
      .select("balance,total_earnings")
      .eq("user_id", user.id)
      .single();

    if (walletError) throw walletError;

    res.json({
      success: true,
      message: "Daily reward claimed successfully!",
      result: data,
      wallet
    });
  } catch (error) {
    console.error("Prime claim:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not claim reward."
    });
  }
});

// Admin: list Prime packages
app.get("/api/admin/prime-packages", adminAuth, async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ success: false, message: "Database is not configured." });
    if (!(await primeAdminAllowed(res))) return;

    const { data, error } = await supabase
      .from("prime_packages")
      .select("id,name,price,daily_reward,duration_days,is_active,created_at,updated_at")
      .order("created_at", { ascending: false });

    if (error) throw error;

    res.json({ success: true, packages: data || [] });
  } catch (error) {
    console.error("Admin Prime packages:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load Prime packages."
    });
  }
});

// Admin: create or update package
// Existing purchases retain the reward saved at purchase time.
app.post("/api/admin/prime-packages", adminAuth, async (req, res) => {
  try {
    if (!supabase) return res.status(503).json({ success: false, message: "Database is not configured." });
    if (!(await primeAdminAllowed(res))) return;

    const id = req.body?.id ? String(req.body.id) : null;
    const name = String(req.body?.name || "").trim();
    const price = Number(req.body?.price);
    const dailyReward = Number(req.body?.daily_reward);
    const isActive = req.body?.is_active ?? true;

    if (
      name.length < 2 ||
      name.length > 80 ||
      !Number.isFinite(price) ||
      price <= 0 ||
      price > 1000000 ||
      Math.round(price * 100) !== price * 100 ||
      !Number.isFinite(dailyReward) ||
      dailyReward <= 0 ||
      dailyReward > 1000000 ||
      Math.round(dailyReward * 100) !== dailyReward * 100 ||
      typeof isActive !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid package name, price and daily reward."
      });
    }

    if (id && !/^[0-9a-f-]{36}$/i.test(id)) {
      return res.status(400).json({ success: false, message: "Invalid package ID." });
    }

    const row = {
      name,
      price: price.toFixed(2),
      daily_reward: dailyReward.toFixed(2),
      duration_days: 30,
      is_active: isActive,
      updated_at: new Date().toISOString()
    };

    const query = id
      ? supabase.from("prime_packages").update(row).eq("id", id)
      : supabase.from("prime_packages").insert(row);

    const { data, error } = await query
      .select("id,name,price,daily_reward,duration_days,is_active,created_at,updated_at")
      .single();

    if (error) throw error;

    res.json({
      success: true,
      message: id
        ? "Prime package updated successfully."
        : "Prime package created successfully.",
      package: data
    });
  } catch (error) {
    console.error("Save Prime package:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not save Prime package."
    });
  }
});

// Admin login
app.post("/api/admin/login", (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const record = loginAttempts.get(ip) || { count: 0, until: 0 };

  if (record.until > now) {
    return res.status(429).json({
      success: false,
      message: "Too many attempts. Try again later."
    });
  }

  if (
    !ADMIN_PASSWORD ||
    !ADMIN_SESSION_SECRET ||
    ADMIN_SESSION_SECRET.length < 32
  ) {
    return res.status(503).json({
      success: false,
      message: "Admin login is not configured in Render."
    });
  }

  const supplied = String(req.body?.password || "");

  if (!safeEqual(supplied, ADMIN_PASSWORD)) {
    record.count++;

    if (record.count >= 5) {
      record.count = 0;
      record.until = now + 15 * 60 * 1000;
    }

    loginAttempts.set(ip, record);

    return res.status(401).json({
      success: false,
      message: "Incorrect password."
    });
  }

  loginAttempts.delete(ip);

  const token = signSession({
    admin: true,
    exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60
  });

  res.json({
    success: true,
    token,
    expiresIn: 28800
  });
});

// Admin dashboard
app.get("/api/admin/dashboard", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const [
      users,
      wallets,
      pending,
      deposits,
      withdrawals,
      pendingWithdrawals
    ] = await Promise.all([
      supabase.from("profiles").select("telegram_id", { count: "exact", head: true }),
      supabase.from("wallets").select("balance,total_earnings").limit(10000),
      supabase.from("transactions")
        .select("id,user_id,amount,payment_method,account_number,reference_id,status,created_at")
        .eq("transaction_type", "deposit")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("transactions")
        .select("id,user_id,amount,status,created_at")
        .eq("transaction_type", "deposit")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("transactions")
        .select("id,user_id,amount,payment_method,account_number,status,created_at")
        .eq("transaction_type", "withdraw")
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.from("transactions")
        .select("id,user_id,amount,payment_method,account_number,status,created_at")
        .eq("transaction_type", "withdraw")
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(100)
    ]);

    for (const result of [
      users,
      wallets,
      pending,
      deposits,
      withdrawals,
      pendingWithdrawals
    ]) {
      if (result.error) throw result.error;
    }

    const walletRows = wallets.data || [];

    const totalWallet = walletRows.reduce(
      (sum, row) => sum + Number(row.balance || 0),
      0
    );

    const totalEarnings = walletRows.reduce(
      (sum, row) => sum + Number(row.total_earnings || 0),
      0
    );

    res.json({
      success: true,
      stats: {
        totalUsers: users.count || 0,
        walletsLoaded: walletRows.length,
        totalWallet,
        totalEarnings,
        pendingDeposits: (pending.data || []).length,
        pendingWithdrawals: (pendingWithdrawals.data || []).length
      },
      pendingDeposits: pending.data || [],
      recentDeposits: deposits.data || [],
      pendingWithdrawals: pendingWithdrawals.data || [],
      recentWithdrawals: withdrawals.data || []
    });
  } catch (error) {
    console.error("Admin dashboard:", error.message);
    res.status(500).json({
      success: false,
      message: "Could not load dashboard data."
    });
  }
});

// Admin deposit review
app.post("/api/admin/deposits/:id/review", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const id = String(req.params.id || "");
    const action = String(req.body?.action || "");

    if (!/^[0-9a-f-]{36}$/i.test(id) ||
        !["approve", "reject"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Invalid request."
      });
    }

    if (
      !Number.isSafeInteger(ADMIN_TELEGRAM_ID) ||
      !(await isAdmin(ADMIN_TELEGRAM_ID))
    ) {
      return res.status(403).json({
        success: false,
        message: "Configured admin ID is not authorized in admin_users."
      });
    }

    const { data, error } = await supabase.rpc("review_deposit", {
      p_transaction_id: id,
      p_admin_id: ADMIN_TELEGRAM_ID,
      p_action: action
    });

    if (error) {
      const message = /already reviewed/i.test(error.message)
        ? "This request has already been reviewed."
        : "Could not review this deposit.";

      return res.status(400).json({
        success: false,
        message
      });
    }

    res.json({ success: true, result: data });
  } catch (error) {
    console.error("Deposit review:", error.message);
    res.status(500).json({
      success: false,
      message: "Server error."
    });
  }
});

// Admin withdrawal review
app.post("/api/admin/withdrawals/:id/review", adminAuth, async (req, res) => {
  try {
    if (!supabase) {
      return res.status(503).json({
        success: false,
        message: "Database is not configured."
      });
    }

    const id = String(req.params.id || "");
    const action = String(req.body?.action || "");

    if (!/^[0-9a-f-]{36}$/i.test(id) ||
        !["approve", "reject"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Invalid request."
      });
    }

    if (
      !Number.isSafeInteger(ADMIN_TELEGRAM_ID) ||
      !(await isAdmin(ADMIN_TELEGRAM_ID))
    ) {
      return res.status(403).json({
        success: false,
        message: "Configured admin ID is not authorized."
      });
    }

    const { data, error } = await supabase.rpc("review_withdraw", {
      p_transaction_id: id,
      p_admin_id: ADMIN_TELEGRAM_ID,
      p_action: action
    });

    if (error) {
      const message = /already reviewed/i.test(error.message)
        ? "This withdrawal has already been reviewed."
        : "Could not review this withdrawal.";

      return res.status(400).json({
        success: false,
        message
      });
    }

    res.json({ success: true, result: data });
  } catch (error) {
    console.error("Withdrawal review:", error.message);
    res.status(500).json({
      success: false,
      message: "Server error."
    });
  }
});
// ================= ADMIN TELEGRAM BOT =================

let adminBot = null;

if (ADMIN_BOT_TOKEN) {
  adminBot = new Telegraf(ADMIN_BOT_TOKEN);

  async function adminAccess(ctx) {
    if (!supabase) {
      await ctx.reply("Database is not configured.");
      return false;
    }

    const allowed = await isAdmin(ctx.from.id);

    if (!allowed) {
      await ctx.reply("⛔ Unauthorized access.");
      return false;
    }

    return true;
  }

  adminBot.start(async (ctx) => {
    if (!(await adminAccess(ctx))) return;

    return ctx.reply(
      "🛡️ Welcome to ESY EARN BD ADMIN\n\nChoose an option:",
      Markup.inlineKeyboard([
        [Markup.button.callback("📊 Dashboard", "ab_dashboard")],
        [
          Markup.button.callback("📥 Deposits", "ab_deposits"),
          Markup.button.callback("📤 Withdrawals", "ab_withdrawals")
        ],
        [Markup.button.callback("💎 Prime Packages", "ab_packages")]
      ])
    );
  });

  adminBot.command("admin", async (ctx) => {
    if (!(await adminAccess(ctx))) return;

    return ctx.reply(
      "🛡️ ESY EARN BD ADMIN MENU",
      Markup.inlineKeyboard([
        [Markup.button.callback("📊 Dashboard", "ab_dashboard")],
        [
          Markup.button.callback("📥 Deposits", "ab_deposits"),
          Markup.button.callback("📤 Withdrawals", "ab_withdrawals")
        ],
        [Markup.button.callback("💎 Prime Packages", "ab_packages")]
      ])
    );
  });

  adminBot.command("dashboard", async (ctx) => {
    if (!(await adminAccess(ctx))) return;

    try {
      const [users, wallets, deposits, withdrawals] = await Promise.all([
        supabase.from("profiles").select("*", { count: "exact", head: true }),
        supabase.from("wallets").select("balance"),
        supabase.from("transactions").select("*", { count: "exact", head: true })
          .eq("transaction_type", "deposit").eq("status", "pending"),
        supabase.from("transactions").select("*", { count: "exact", head: true })
          .eq("transaction_type", "withdraw").eq("status", "pending")
      ]);

      if (users.error) throw users.error;
      if (wallets.error) throw wallets.error;
      if (deposits.error) throw deposits.error;
      if (withdrawals.error) throw withdrawals.error;

      const balance = (wallets.data || []).reduce(
        (sum, wallet) => sum + Number(wallet.balance || 0), 0
      );

      return ctx.reply(
        "📊 ADMIN DASHBOARD\n\n" +
        `👥 Total Users: ${users.count || 0}\n` +
        `💰 Wallet Balance: ৳${balance.toFixed(2)}\n` +
        `📥 Pending Deposits: ${deposits.count || 0}\n` +
        `📤 Pending Withdrawals: ${withdrawals.count || 0}`
      );
    } catch (error) {
      console.error("Admin dashboard:", error.message);
      return ctx.reply("Could not load dashboard.");
    }
  });

  adminBot.command("deposits", async (ctx) => {
    if (!(await adminAccess(ctx))) return;

    try {
      const { data, error } = await supabase
        .from("transactions")
        .select("id,user_id,amount,payment_method,account_number,reference_id,created_at")
        .eq("transaction_type", "deposit")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(10);

      if (error) throw error;

      if (!data?.length) return ctx.reply("✅ No pending deposits.");

      for (const d of data) {
        await ctx.reply(
          `📥 DEPOSIT REQUEST\n\n` +
          `User: ${d.user_id}\n` +
          `Amount: ৳${d.amount}\n` +
          `Method: ${d.payment_method}\n` +
          `Account: ${d.account_number}\n` +
          `Reference: ${d.reference_id}\n` +
          `Transaction: ${d.id}`
        );
      }
    } catch (error) {
      console.error("Admin deposits:", error.message);
      return ctx.reply("Could not load deposits.");
    }
  });

  adminBot.command("withdrawals", async (ctx) => {
    if (!(await adminAccess(ctx))) return;

    try {
      const { data, error } = await supabase
        .from("transactions")
        .select("id,user_id,amount,payment_method,account_number,created_at")
        .eq("transaction_type", "withdraw")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(10);

      if (error) throw error;

      if (!data?.length) return ctx.reply("✅ No pending withdrawals.");

      for (const w of data) {
        await ctx.reply(
          `📤 WITHDRAWAL REQUEST\n\n` +
          `User: ${w.user_id}\n` +
          `Amount: ৳${w.amount}\n` +
          `Method: ${w.payment_method}\n` +
          `Account: ${w.account_number}\n` +
          `Transaction: ${w.id}`
        );
      }
    } catch (error) {
      console.error("Admin withdrawals:", error.message);
      return ctx.reply("Could not load withdrawals.");
    }
  });

  adminBot.command("packages", async (ctx) => {
    if (!(await adminAccess(ctx))) return;

    try {
      const { data, error } = await supabase
        .from("prime_packages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) throw error;

      if (!data?.length) return ctx.reply("No Prime packages found.");

      for (const p of data) {
        await ctx.reply(
          `💎 ${p.name}\n` +
          `Price: ৳${p.price}\n` +
          `Daily Reward: ৳${p.daily_reward}\n` +
          `Status: ${p.is_active ? "Active" : "Inactive"}`
        );
      }
    } catch (error) {
      console.error("Admin packages:", error.message);
      return ctx.reply("Could not load packages.");
    }
  });

  adminBot.catch((error) => {
    console.error("Admin Bot error:", error.message);
  });

  adminBot.launch()
    .then(() => console.log("Admin Telegram Bot started!"))
    .catch((error) => console.error("Admin Bot failed:", error.message));
}
// Telegram bot
let bot = null;

if (BOT_TOKEN) {
  bot = new Telegraf(BOT_TOKEN);

  // USER BOT START + REFERRAL
  bot.start(async (ctx) => {
    try {
      const match = String(ctx.startPayload || "")
        .match(/^ref_(ESY[A-Z0-9]{10})$/i);

      if (match && supabase) {
        const newUserId = ctx.from.id;

        const { data: existing, error: existingError } = await supabase
          .from("profiles")
          .select("telegram_id")
          .eq("telegram_id", newUserId)
          .maybeSingle();

        if (existingError) throw existingError;

        if (!existing) {
          const { data: referrer, error: referrerError } = await supabase
            .from("profiles")
            .select("telegram_id")
            .eq("referral_code", match[1].toUpperCase())
            .maybeSingle();

          if (referrerError) throw referrerError;

          if (referrer && Number(referrer.telegram_id) !== Number(newUserId)) {
            const { error } = await supabase
              .from("referral_attributions")
              .upsert(
                {
                  new_user_id: newUserId,
                  referrer_id: referrer.telegram_id
                },
                {
                  onConflict: "new_user_id",
                  ignoreDuplicates: true
                }
              );

            if (error) throw error;
          }
        }
      }
    } catch (error) {
      console.error("Referral start payload:", error.message);
    }

    return ctx.reply("Welcome to ESY EARN BD! 🎉", {
      reply_markup: {
        inline_keyboard: [[
          {
            text: "🚀 Open ESY EARN BD",
            web_app: { url: MINI_APP_URL }
          }
        ]]
      }
    });
  });

  // ADMIN SECURITY
  async function checkBotAdmin(ctx) {
    if (!supabase) {
      await ctx.reply("Database is not configured.");
      return false;
    }

    if (!(await isAdmin(ctx.from.id))) {
      await ctx.reply("⛔ You are not authorized.");
      return false;
    }

    return true;
  }

  // ADMIN MENU
  bot.command("admin", async (ctx) => {
    if (!(await checkBotAdmin(ctx))) return;

    return ctx.reply(
      "🛡️ ESY EARN BD ADMIN PANEL\n\nChoose an option:",
      Markup.inlineKeyboard([
        [Markup.button.callback("📊 Dashboard", "admin_dashboard")],
        [
          Markup.button.callback("📥 Deposits", "admin_deposits"),
          Markup.button.callback("📤 Withdrawals", "admin_withdrawals")
        ],
        [Markup.button.callback("💎 Prime Packages", "admin_packages")]
      ])
    );
  });

  // DASHBOARD
  bot.action("admin_dashboard", async (ctx) => {
    try {
      if (!(await checkBotAdmin(ctx))) {
        return ctx.answerCbQuery();
      }

      const [users, wallets, deposits, withdrawals] = await Promise.all([
        supabase.from("profiles").select("*", { count: "exact", head: true }),
        supabase.from("wallets").select("balance"),
        supabase.from("transactions").select("*", { count: "exact", head: true })
          .eq("transaction_type", "deposit").eq("status", "pending"),
        supabase.from("transactions").select("*", { count: "exact", head: true })
          .eq("transaction_type", "withdraw").eq("status", "pending")
      ]);

      if (users.error) throw users.error;
      if (wallets.error) throw wallets.error;
      if (deposits.error) throw deposits.error;
      if (withdrawals.error) throw withdrawals.error;

      const totalBalance = (wallets.data || []).reduce(
        (sum, item) => sum + Number(item.balance || 0), 0
      );

      await ctx.answerCbQuery();

      return ctx.reply(
        "📊 ESY EARN BD DASHBOARD\n\n" +
        `👥 Total Users: ${users.count || 0}\n` +
        `💰 Total Wallet Balance: ৳${totalBalance.toFixed(2)}\n` +
        `📥 Pending Deposits: ${deposits.count || 0}\n` +
        `📤 Pending Withdrawals: ${withdrawals.count || 0}`
      );
    } catch (error) {
      console.error("Admin dashboard:", error.message);
      return ctx.reply("Could not load dashboard.");
    }
  });

  // PENDING DEPOSITS
  async function showPendingDeposits(ctx) {
    const { data, error } = await supabase
      .from("transactions")
      .select("id,user_id,amount,payment_method,account_number,reference_id,created_at")
      .eq("transaction_type", "deposit")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(10);

    if (error) throw error;

    if (!data?.length) return ctx.reply("✅ No pending deposits found.");

    await ctx.reply(`📥 Pending Deposits: ${data.length}`);

    for (const d of data) {
      await ctx.reply(
        `💰 DEPOSIT REQUEST\n\n` +
        `👤 User ID: ${d.user_id}\n` +
        `💵 Amount: ৳${d.amount}\n` +
        `🏦 Method: ${d.payment_method}\n` +
        `📱 Account: ${d.account_number}\n` +
        `🧾 Reference: ${d.reference_id}\n` +
        `🆔 Transaction: ${d.id}`,
        Markup.inlineKeyboard([[
          Markup.button.callback("✅ Approve", `dep_approve:${d.id}`),
          Markup.button.callback("❌ Reject", `dep_reject:${d.id}`)
        ]])
      );
    }
  }

  bot.action("admin_deposits", async (ctx) => {
    try {
      if (!(await checkBotAdmin(ctx))) return ctx.answerCbQuery();
      await ctx.answerCbQuery();
      await showPendingDeposits(ctx);
    } catch (error) {
      console.error("Admin deposits:", error.message);
      ctx.reply("Could not load deposits.");
    }
  });

  // PENDING WITHDRAWALS - VIEW ONLY
  bot.action("admin_withdrawals", async (ctx) => {
    try {
      if (!(await checkBotAdmin(ctx))) return ctx.answerCbQuery();

      const { data, error } = await supabase
        .from("transactions")
        .select("id,user_id,amount,payment_method,account_number,created_at")
        .eq("transaction_type", "withdraw")
        .eq("status", "pending")
        .order("created_at", { ascending: true })
        .limit(10);

      if (error) throw error;

      await ctx.answerCbQuery();

      if (!data?.length) return ctx.reply("✅ No pending withdrawals found.");

      await ctx.reply(`📤 Pending Withdrawals: ${data.length}`);

      for (const item of data) {
        await ctx.reply(
          `📤 WITHDRAW REQUEST\n\n` +
          `👤 User ID: ${item.user_id}\n` +
          `💵 Amount: ৳${item.amount}\n` +
          `🏦 Method: ${item.payment_method}\n` +
          `📱 Account: ${item.account_number}\n` +
          `🆔 Transaction: ${item.id}`
        );
      }
    } catch (error) {
      console.error("Admin withdrawals:", error.message);
      ctx.reply("Could not load withdrawals.");
    }
  });

  // PRIME PACKAGE LIST
  bot.action("admin_packages", async (ctx) => {
    try {
      if (!(await checkBotAdmin(ctx))) return ctx.answerCbQuery();

      const { data, error } = await supabase
        .from("prime_packages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20);

      if (error) throw error;

      await ctx.answerCbQuery();

      if (!data?.length) return ctx.reply("No Prime packages found.");

      let message = "💎 PRIME PACKAGES\n\n";

      for (const p of data) {
        message +=
          `📦 ${p.name}\n` +
          `💰 Price: ৳${p.price}\n` +
          `🎁 Daily Reward: ৳${p.daily_reward}\n` +
          `📌 Status: ${p.is_active ? "Active" : "Inactive"}\n\n`;
      }

      return ctx.reply(message);
    } catch (error) {
      console.error("Admin packages:", error.message);
      return ctx.reply("Could not load Prime packages.");
    }
  });

  // OLD PENDING COMMAND
  bot.command("pending", async (ctx) => {
    try {
      if (!(await checkBotAdmin(ctx))) return;
      await showPendingDeposits(ctx);
    } catch (error) {
      console.error("Pending command:", error.message);
      ctx.reply("Could not load pending deposits.");
    }
  });

  // DEPOSIT APPROVE / REJECT
  for (const action of ["approve", "reject"]) {
    bot.action(
      new RegExp(`^dep_${action}:([0-9a-f-]{36})$`, "i"),
      async (ctx) => {
        try {
          if (!(await isAdmin(ctx.from.id))) {
            return ctx.answerCbQuery("Unauthorized", { show_alert: true });
          }

          const { data, error } = await supabase.rpc("review_deposit", {
            p_transaction_id: ctx.match[1],
            p_admin_id: ctx.from.id,
            p_action: action
          });

          if (error) {
            return ctx.answerCbQuery("Failed: " + error.message, {
              show_alert: true
            });
          }

          await ctx.answerCbQuery(
            action === "approve" ? "Approved!" : "Rejected!"
          );

          return ctx.editMessageText(
            ctx.callbackQuery.message.text +
            (action === "approve"
              ? `\n\n✅ APPROVED — ৳${data.amount}`
              : "\n\n❌ REJECTED")
          );
        } catch (error) {
          console.error("Deposit action:", error.message);
          return ctx.answerCbQuery("Something went wrong.", {
            show_alert: true
          });
        }
      }
    );
  }

  bot.catch((err) => console.error("Telegram Bot error:", err.message));

  bot.launch()
    .then(() => console.log("Telegram Bot started!"))
    .catch((err) => console.error("Telegram Bot failed:", err.message));
}

app.listen(PORT, () => {
  console.log(`ESY EARN BD server running on port ${PORT}`);
});

process.once("SIGINT", () => {
  bot?.stop("SIGINT");
  adminBot?.stop("SIGINT");
});

process.once("SIGTERM", () => {
  bot?.stop("SIGTERM");
  adminBot?.stop("SIGTERM");
});

// ===== ربات فروشگاهی + کافی‌نت آنلاین دیجی‌تک — نسخه Google Apps Script (وب‌هوک تلگرام، دیتابیس گوگل شیت) =====
// پایه: «مسترکد ساخت ربات فروشگاهی» با همه‌ی امکاناتش + خدمات کافی‌نت دیجی‌تک.
// فایل‌ها: Code.gs (این فایل)، Config.gs، Services.gs، Cafenet.gs، AdminExtra.gs، Jalali.gs، Assistant.gs
// (یا فقط AllInOne.gs که همه را با هم دارد).

const APP = {
  VERSION: "2.0.0-digitech",
  SHEETS: {
    SETTINGS: "Settings",
    PRODUCTS: "Products",
    ORDERS: "Orders",
    SESSIONS: "Sessions",
    SUPPORT: "Support",
    USERS: "Users",
    SVC_ORDERS: "ServiceOrders",
    ORDER_DOCS: "OrderDocs",
    SVC_PRICES: "ServicePrices",
    REPORTS: "Reports"
  },
  PRODUCT_TYPES: {
    PHYSICAL: "physical",
    DIGITAL: "digital",
    SERVICE: "service"
  }
};

// حافظه‌ی موقت همین اجرا (هر درخواست تلگرام یک اجرای جدا است)
var MEMO_ = { settings: null, sessions: {}, headers: {}, db: null, sheets: {} };

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("🤖 راه‌اندازی فروشگاه")
    .addItem("۱. ساخت دیتابیس", "setupProject")
    .addItem("۲. ثبت یا تغییر توکن ربات", "saveBotToken")
    .addSeparator()
    .addItem("۳. اتصال ربات بعد از Deploy", "connectWebhook")
    .addItem("بررسی اتصال ربات", "checkWebhook")
    .addSeparator()
    .addItem("نمایش کد مدیریت", "showClaimCode")
    .addItem("ساخت کد مدیریت جدید", "resetClaimCode")
    .addSeparator()
    .addItem("⏰ فعال‌سازی یادآوری و پاک‌سازی خودکار", "installHousekeeping")
    .addItem("قطع اتصال ربات", "disconnectWebhook")
    .addToUi();
}

function doGet() {
  return HtmlService.createHtmlOutput(
    "Store Bot is running. Version " + APP.VERSION
  );
}

function setupProject() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty("SPREADSHEET_ID", ss.getId());

  ensureSheet_(APP.SHEETS.SETTINGS, ["key", "value"]);
  ensureSheet_(APP.SHEETS.PRODUCTS, [
    "product_id", "name", "price", "description", "delivery_type",
    "photo_file_id", "digital_file_id", "digital_file_type", "stock", "active",
    "created_at", "updated_at"
  ]);
  ensureSheet_(APP.SHEETS.ORDERS, [
    "order_id", "user_id", "username", "customer_name", "phone",
    "address", "details", "product_id", "product_name", "delivery_type",
    "quantity", "subtotal", "shipping", "total", "receipt_file_id",
    "receipt_type", "status", "created_at", "updated_at"
  ]);
  ensureSheet_(APP.SHEETS.SESSIONS, [
    "user_id", "username", "first_name", "state", "data_json", "updated_at"
  ]);
  ensureSheet_(APP.SHEETS.SUPPORT, [
    "ticket_id", "user_id", "username", "message_type", "message_text",
    "file_id", "status", "created_at"
  ]);
  ensureSheet_(APP.SHEETS.USERS, [
    "user_id", "chat_id", "username", "first_name", "joined_at"
  ]);
  ensureSheet_(APP.SHEETS.SVC_ORDERS, SVC_ORDER_HEADERS_);
  ensureSheet_(APP.SHEETS.ORDER_DOCS, ["order_id", "chat_id", "message_id", "kind", "created_at"]);
  ensureSheet_(APP.SHEETS.SVC_PRICES, ["service_id", "service_title", "price", "updated_at"]);
  ensureSheet_(APP.SHEETS.REPORTS, ["گزارش"]);

  const defaults = {
    STORE_NAME: DT.STORE_NAME,
    WELCOME_TEXT: DT.WELCOME_TEXT,
    CARD_NUMBER: "",
    CARD_HOLDER: "",
    SHIPPING_COST: "0",
    CURRENCY: "تومان",
    ADMIN_ID: "",
    STORE_READY: "false",
    CLAIM_CODE: generateClaimCode_(),
    SUPPORT_TEXT: DT.SUPPORT_TEXT,
    WORK_START: String(DT.WORK_START),
    WORK_END: String(DT.WORK_END),
    DISCOUNT_CODES: DT.DISCOUNT_CODES,
    DELETE_DOCS_ON_DONE: DT.DELETE_DOCS_ON_DONE
  };

  Object.keys(defaults).forEach(function(key) {
    if (getSetting_(key) === "") {
      setSetting_(key, defaults[key]);
    }
  });

  styleSheets_();
  SpreadsheetApp.getActive().toast(
    "دیتابیس ساخته شد. حالا از منوی راه‌اندازی، توکن ربات رو ثبت کن.",
    "آماده شد",
    8
  );
}

function saveBotToken() {
  const ui = SpreadsheetApp.getUi();
  const result = ui.prompt(
    "ثبت توکن ربات",
    "توکنی که BotFather داده رو وارد کن. توکن داخل سلول‌های شیت ذخیره نمی‌شه.",
    ui.ButtonSet.OK_CANCEL
  );

  if (result.getSelectedButton() !== ui.Button.OK) return;

  const token = String(result.getResponseText() || "").trim();
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(token)) {
    ui.alert("فرمت توکن درست به نظر نمی‌رسه.");
    return;
  }

  PropertiesService.getScriptProperties().setProperty("BOT_TOKEN", token);
  ui.alert("توکن با موفقیت ثبت شد.");
}

function connectWebhook() {
  const ui = SpreadsheetApp.getUi();
  const token = getBotToken_();

  if (!token) {
    ui.alert("اول توکن ربات رو ثبت کن.");
    return;
  }

  const result = ui.prompt(
    "اتصال ربات",
    "آدرس Web App که به /exec ختم میشه رو وارد کن.",
    ui.ButtonSet.OK_CANCEL
  );

  if (result.getSelectedButton() !== ui.Button.OK) {
    return;
  }

  const webAppUrl = String(result.getResponseText() || "").trim();
  const validUrl = /^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(webAppUrl);

  if (!validUrl) {
    ui.alert(
      "آدرس درست نیست.\n\n" +
      "آدرس باید با https شروع بشه و به /exec ختم بشه."
    );
    return;
  }

  try {
    const testResponse = UrlFetchApp.fetch(webAppUrl, {
      method: "get",
      followRedirects: true,
      muteHttpExceptions: true
    });

    const statusCode = testResponse.getResponseCode();

    if (statusCode !== 200) {
      ui.alert(
        "این آدرس Web App فعال نیست.\n\n" +
        "کد خطا: " + statusCode
      );
      return;
    }
  } catch (error) {
    ui.alert(
      "امکان بازکردن آدرس Web App وجود نداره.\n\n" +
      error.message
    );
    return;
  }

  PropertiesService
    .getScriptProperties()
    .setProperty("WEB_APP_URL", webAppUrl);

  const response = telegramRequest_("setWebhook", {
    url: webAppUrl,
    max_connections: 1,
    drop_pending_updates: true,
    allowed_updates: ["message", "callback_query"]
  });

  if (response.ok) {
    const profileNote = setBotProfile_();
    ui.alert(
      "✅ ربات با موفقیت متصل شد.\n\n" +
      "حالا کد مدیریت رو داخل تلگرام ارسال کن." +
      (profileNote ? "\n\n" + profileNote : "")
    );
  } else {
    ui.alert(
      "اتصال انجام نشد:\n\n" +
      JSON.stringify(response)
    );
  }
}

// نام، توضیحات و دستورهای ربات در تلگرام (برای پیدا شدن در جستجو)
function setBotProfile_() {
  const notes = [];
  const calls = [
    ["setMyName", { name: DT.BOT_DISPLAY_NAME }],
    ["setMyDescription", { description: DT.BOT_DESC }],
    ["setMyShortDescription", { short_description: DT.BOT_SHORT_DESC }],
    ["setMyCommands", { commands: [
      { command: "start", description: "منوی خدمات کافینت آنلاین" },
      { command: "help", description: "راهنما و سؤالات متداول" },
      { command: "cancel", description: "لغو عملیات" }
    ] }]
  ];
  calls.forEach(function(c) {
    const r = telegramRequest_(c[0], c[1]);
    if (!r.ok) notes.push(c[0] + ": " + (r.description || "خطا"));
  });
  return notes.length ? "تنظیم نام/توضیحات ربات (مهم نیست، بعداً دوباره امتحان می‌شود):\n" + notes.join("\n") : "";
}

function checkWebhook() {
  const ui = SpreadsheetApp.getUi();
  const token = getBotToken_();
  if (!token) {
    ui.alert("توکن ربات ثبت نشده.");
    return;
  }

  const response = telegramRequest_("getWebhookInfo", {});
  if (!response.ok) {
    ui.alert("بررسی اتصال ناموفق بود:\n" + JSON.stringify(response));
    return;
  }

  const info = response.result || {};
  ui.alert(
    "وضعیت اتصال\n\n" +
    "URL: " + (info.url || "ثبت نشده") + "\n" +
    "پیام‌های در انتظار: " + (info.pending_update_count || 0) + "\n" +
    "آخرین خطا: " + (info.last_error_message || "ندارد")
  );
}

function disconnectWebhook() {
  const ui = SpreadsheetApp.getUi();
  const token = getBotToken_();
  if (!token) {
    ui.alert("توکن ربات ثبت نشده.");
    return;
  }

  const response = telegramRequest_("deleteWebhook", {
    drop_pending_updates: true
  });

  ui.alert(response.ok ? "اتصال ربات قطع شد." : "قطع اتصال ناموفق بود.");
}

function showClaimCode() {
  SpreadsheetApp.getUi().alert(
    "کد مدیریت فروشگاه:\n\n" + getSetting_("CLAIM_CODE") +
    "\n\nداخل ربات این دستور رو بفرست:\n/claim " + getSetting_("CLAIM_CODE")
  );
}

function resetClaimCode() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert(
    "ساخت کد جدید",
    "کد قبلی باطل بشه و یک کد مدیریت جدید ساخته بشه؟",
    ui.ButtonSet.YES_NO
  );

  if (answer !== ui.Button.YES) return;

  const code = generateClaimCode_();
  setSetting_("CLAIM_CODE", code);
  setSetting_("ADMIN_ID", "");
  setSetting_("STORE_READY", "false");
  ui.alert("کد جدید:\n\n" + code + "\n\nدستور تلگرام:\n/claim " + code);
}

function doPost(e) {
  let lock = null;
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return HtmlService.createHtmlOutput("OK");
    }

    const update = JSON.parse(e.postData.contents);
    const updateId = String(update.update_id || "");
    const cache = CacheService.getScriptCache();

    // جلوگیری از پردازش هم‌زمان (نوشتن هم‌زمان در شیت)
    lock = LockService.getScriptLock();
    lock.waitLock(25000);

    if (updateId && cache.get("update_" + updateId)) {
      return HtmlService.createHtmlOutput("OK");
    }

    if (updateId) {
      cache.put("update_" + updateId, "1", 21600);
    }

    if (update.callback_query) {
      handleCallbackQuery_(update.callback_query);
    } else if (update.message) {
      handleMessage_(update.message);
    }
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
  } finally {
    if (lock) {
      try { lock.releaseLock(); } catch (ignore) {}
    }
  }

  return HtmlService.createHtmlOutput("OK");
}

const CUSTOMER_MENU_BUTTONS_ = [
  "🗂 خدمات کافی‌نت", "🛍 محصولات", "🛍 مشاهده محصولات", "🔎 جستجو", "🤖 دستیار",
  "📎 ارسال مدارک برای سفارش", "📦 سفارش‌های من", "💬 پشتیبانی", "❓ سؤالات متداول"
];

const ADMIN_MENU_BUTTONS_ = [
  "🗂 سفارش خدمات", "🧾 سفارش‌ها", "💰 قیمت خدمات", "📊 گزارش فروش", "📈 آمار", "📣 پیام همگانی",
  "➕ افزودن محصول", "🛍 محصولات من", "💬 پیام مشتری‌ها", "⚙️ تنظیمات فروشگاه", "🧪 بررسی سلامت ربات", "👁 منوی مشتری"
];

function handleMessage_(message) {
  if (!message.chat || message.chat.type && message.chat.type !== "private") return;
  const chatId = String(message.chat.id);
  const userId = String(message.from ? message.from.id : message.chat.id);
  const text = String(message.text || "").trim();
  const isAdmin = isAdmin_(userId);

  if (message.from && !isAdmin) registerUser_(message.from, chatId);

  if (text === "/start" || text.indexOf("/start ") === 0) {
    clearSession_(userId);
    clearOtpWait_(userId);

    if (isAdmin) {
      showAdminMenu_(chatId, "به پنل مدیریت فروشگاه خوش اومدی.");
    } else if (!getSetting_("ADMIN_ID")) {
      sendMessage_(
        chatId,
        "این فروشگاه هنوز راه‌اندازی نشده. مدیر باید با دستور /claim فروشگاه رو فعال کنه."
      );
    } else {
      showCustomerMenu_(chatId);
    }
    return;
  }

  if (text.indexOf("/claim") === 0) {
    handleClaim_(message, text);
    return;
  }

  if (text === "/cancel" || text === "❌ لغو عملیات") {
    clearSession_(userId);
    if (isAdmin) {
      showAdminMenu_(chatId, "عملیات لغو شد.");
    } else {
      showCustomerMenu_(chatId, "عملیات لغو شد.");
    }
    return;
  }

  if (text === "/myid") {
    sendMessage_(chatId, "آیدی شما: " + userId);
    return;
  }

  if (text === "/help") {
    showFaq_(chatId);
    return;
  }

  // دستورهای متنی مدیر (/ok /no /done /code /wipe /send /price /setprice /report /stats /broadcast /setai)
  if (isAdmin && text.charAt(0) === "/" && handleAdminCommand_(message, text)) {
    return;
  }

  // دکمه‌های منوی اصلی مشتری همیشه کار می‌کنند و مرحله‌ی نیمه‌کاره را می‌بندند
  if (CUSTOMER_MENU_BUTTONS_.indexOf(text) !== -1) {
    const current = getSession_(userId);
    if (current && current.state.indexOf("CUSTOMER_") === 0) clearSession_(userId);
    handleCustomerMenuMessage_(message);
    return;
  }

  // دکمه‌های منوی مدیر هم مرحله‌ی نیمه‌کاره‌ی مدیر را می‌بندند
  if (isAdmin && ADMIN_MENU_BUTTONS_.indexOf(text) !== -1) {
    clearSession_(userId);
    handleAdminMenuMessage_(message);
    return;
  }

  // کد پیامکی که مدیر از مشتری خواسته
  const otpOrder = getOtpWait_(userId);
  if (otpOrder && text && text.charAt(0) !== "/") {
    relayOtp_(message, otpOrder);
    return;
  }

  const session = getSession_(userId);

  if (session) {
    if (isAdmin && session.state.indexOf("ADMIN_") === 0) {
      handleAdminState_(message, session);
      return;
    }

    if (session.state.indexOf("CUSTOMER_") === 0) {
      handleCustomerState_(message, session);
      return;
    }
  }

  if (isAdmin) {
    handleAdminMenuMessage_(message);
  } else {
    handleCustomerMenuMessage_(message);
  }
}

function handleClaim_(message, text) {
  const chatId = String(message.chat.id);
  const userId = String(message.from ? message.from.id : message.chat.id);
  const parts = text.split(/\s+/);
  const enteredCode = normalizeDigits_(parts[1] || "");
  const currentAdminId = getSetting_("ADMIN_ID");

  if (currentAdminId) {
    if (String(currentAdminId) === userId) {
      showAdminMenu_(chatId, "این حساب از قبل مدیر فروشگاهه.");
    } else {
      sendMessage_(chatId, "این فروشگاه قبلاً یک مدیر فعال داره.");
    }
    return;
  }

  if (!enteredCode || enteredCode !== getSetting_("CLAIM_CODE")) {
    sendMessage_(chatId, "کد مدیریت درست نیست. دستور باید شبیه این باشه:\n/claim 123456");
    return;
  }

  setSetting_("ADMIN_ID", userId);
  setSession_(message.from, "ADMIN_SETUP_STORE_NAME", {});
  sendMessage_(
    chatId,
    "✅ مدیریت فروشگاه به نام شما ثبت شد.\n\nحالا اسم فروشگاهت رو بفرست.\n" +
    "(برای ماندن «" + (getSetting_("STORE_NAME") || DT.STORE_NAME) + "» روی «رد کردن» بزن.)",
    skipCancelKeyboard_()
  );
}

function handleAdminMenuMessage_(message) {
  const chatId = String(message.chat.id);
  const text = String(message.text || "").trim();

  if (text === "➕ افزودن محصول") {
    setSession_(message.from, "ADMIN_ADD_NAME", {});
    sendMessage_(chatId, "اسم محصول یا خدمت رو بفرست.", cancelKeyboard_());
    return;
  }

  if (text === "🛍 محصولات من") {
    showAdminProducts_(chatId);
    return;
  }

  if (text === "🧾 سفارش‌ها") {
    showAdminOrders_(chatId);
    return;
  }

  if (text === "🗂 سفارش خدمات") {
    showSvcQueue_(chatId);
    return;
  }

  if (text === "💰 قیمت خدمات") {
    showPriceCategories_(chatId);
    return;
  }

  if (text === "📊 گزارش فروش") {
    showReportMenu_(chatId);
    return;
  }

  if (text === "📈 آمار") {
    showStats_(chatId);
    return;
  }

  if (text === "📣 پیام همگانی") {
    setSession_(message.from, "ADMIN_BROADCAST", {});
    sendMessage_(chatId, "پیام همگانی رو بفرست (متن، عکس یا فایل). قبل از ارسال، تعداد گیرنده‌ها رو نشونت می‌دم.", cancelKeyboard_());
    return;
  }

  if (text === "💬 پیام مشتری‌ها") {
    showSupportSummary_(chatId);
    return;
  }

  if (text === "⚙️ تنظیمات فروشگاه") {
    showAdminSettings_(chatId);
    return;
  }

  if (text === "🧪 بررسی سلامت ربات") {
    showHealthCheck_(chatId);
    return;
  }

  if (text === "👁 منوی مشتری") {
    showCustomerMenu_(chatId, "👁 این منوی مشتری است (برای آزمایش). برگشت به پنل مدیریت: /start");
    return;
  }

  // مدیر بعد از دیدن «منوی مشتری» می‌تواند مثل مشتری خدمات را امتحان کند
  if (message.photo || message.document) {
    sendMessage_(chatId, "برای فرستادن فایل به مشتری، اول روی «📤 ارسال نتیجه» همان سفارش بزن.");
    return;
  }

  if (text && text.charAt(0) !== "/" && searchServices_(chatId, text)) {
    return;
  }

  showAdminMenu_(chatId, "یکی از گزینه‌های منوی مدیریت رو انتخاب کن.");
}

function handleCustomerMenuMessage_(message) {
  const chatId = String(message.chat.id);
  const userId = String(message.from.id);
  const text = String(message.text || "").trim();

  if (text === "🗂 خدمات کافی‌نت") {
    showCategories_(chatId);
    return;
  }

  if (text === "🛍 محصولات" || text === "🛍 مشاهده محصولات") {
    showProductsPage_(chatId, 0);
    return;
  }

  if (text === "🔎 جستجو") {
    setSession_(message.from, "CUSTOMER_SEARCH", {});
    sendMessage_(chatId, "🔎 اسم کار را بنویسید؛ مثلاً «سوءپیشینه»، «وام ازدواج» یا «پرینت رنگی».", cancelKeyboard_());
    return;
  }

  if (text === "🤖 دستیار") {
    setSession_(message.from, "CUSTOMER_AI", {});
    sendMessage_(
      chatId,
      "🤖 دستیار هوشمند دیجی‌تک\nسؤالتان را بنویسید؛ مثلاً «برای وام ازدواج چه مدارکی لازم است؟» یا «سوءپیشینه چقدر می‌شود؟»",
      cancelKeyboard_()
    );
    return;
  }

  if (text === "📎 ارسال مدارک برای سفارش") {
    showDocsOrderPicker_(chatId, userId);
    return;
  }

  if (text === "📦 سفارش‌های من") {
    showCustomerOrders_(chatId, userId);
    return;
  }

  if (text === "💬 پشتیبانی") {
    setSession_(message.from, "CUSTOMER_SUPPORT", {});
    const support = getSetting_("SUPPORT_TEXT");
    sendMessage_(
      chatId,
      "پیامت رو بفرست. می‌تونی متن، عکس یا فایل ارسال کنی." + (support ? "\n" + support : ""),
      cancelKeyboard_()
    );
    return;
  }

  if (text === "❓ سؤالات متداول") {
    showFaq_(chatId);
    return;
  }

  // عکس/فایل بدون مرحله: اگر سفارش منتظر پرداخت دارد، رسید حساب می‌شود
  if (message.photo || message.document) {
    const pendingOrder = latestSvcOrderByStatus_(userId, ["awaiting_payment"]);
    if (pendingOrder) {
      handleSvcReceipt_(message, pendingOrder.order_id);
      return;
    }
  }

  // پیگیری با کد سفارش
  const code = normalizeDigits_(text).toUpperCase().match(/DT\d{6}/);
  if (code) {
    sendMessage_(chatId, svcStatusText_(code[0], userId));
    return;
  }

  if (text && text.charAt(0) !== "/") {
    if (searchServices_(chatId, text)) return;
    if (text.length > 2) {
      assistantReply_(chatId, text);
      return;
    }
  }

  showCustomerMenu_(chatId, "یکی از گزینه‌های منو رو انتخاب کن.");
}

function handleAdminState_(message, session) {
  const chatId = String(message.chat.id);
  const text = String(message.text || "").trim();
  const data = session.data || {};

  switch (session.state) {
    case "ADMIN_SETUP_STORE_NAME":
      if (!text) return sendMessage_(chatId, "اسم فروشگاه رو به‌صورت متن بفرست.");
      if (text !== "رد کردن") setSetting_("STORE_NAME", text);
      setSession_(message.from, "ADMIN_SETUP_CARD_NUMBER", {});
      sendMessage_(chatId, "شماره کارت فروشگاه رو وارد کن.", cancelKeyboard_());
      return;

    case "ADMIN_SETUP_CARD_NUMBER":
      if (!text) return sendMessage_(chatId, "شماره کارت رو به‌صورت متن بفرست.");
      setSetting_("CARD_NUMBER", normalizeDigits_(text));
      setSession_(message.from, "ADMIN_SETUP_CARD_HOLDER", {});
      sendMessage_(chatId, "نام صاحب کارت رو بفرست.", cancelKeyboard_());
      return;

    case "ADMIN_SETUP_CARD_HOLDER":
      if (!text) return sendMessage_(chatId, "نام صاحب کارت رو بفرست.");
      setSetting_("CARD_HOLDER", text);
      setSession_(message.from, "ADMIN_SETUP_SHIPPING", {});
      sendMessage_(
        chatId,
        "هزینه ارسال رو فقط به‌صورت عدد بفرست. برای ارسال رایگان عدد 0 رو بفرست.",
        cancelKeyboard_()
      );
      return;

    case "ADMIN_SETUP_SHIPPING": {
      const shipping = parseNumber_(text);
      if (shipping === null || shipping < 0) {
        return sendMessage_(chatId, "هزینه ارسال رو فقط به‌صورت عدد بفرست.");
      }
      setSetting_("SHIPPING_COST", String(shipping));
      setSession_(message.from, "ADMIN_SETUP_WELCOME", {});
      sendMessage_(
        chatId,
        "پیام خوش‌آمدگویی فروشگاه رو بفرست یا روی «رد کردن» بزن.",
        skipCancelKeyboard_()
      );
      return;
    }

    case "ADMIN_SETUP_WELCOME":
      if (text && text !== "رد کردن") {
        setSetting_("WELCOME_TEXT", text);
      }
      setSetting_("STORE_READY", "true");
      clearSession_(String(message.from.id));
      showAdminMenu_(
        chatId,
        "✅ فروشگاه راه‌اندازی شد. " + SERVICES.length + " خدمت کافی‌نت آماده‌ی سفارش است.\n" +
        "قیمت‌ها را از «💰 قیمت خدمات» تنظیم کن و اگر خواستی محصول هم اضافه کن."
      );
      return;

    case "ADMIN_ADD_NAME":
      if (!text) return sendMessage_(chatId, "اسم محصول رو به‌صورت متن بفرست.");
      data.name = text;
      setSession_(message.from, "ADMIN_ADD_PRICE", data);
      sendMessage_(chatId, "قیمت رو فقط به‌صورت عدد بفرست.", cancelKeyboard_());
      return;

    case "ADMIN_ADD_PRICE": {
      const price = parseNumber_(text);
      if (price === null || price < 0) {
        return sendMessage_(chatId, "قیمت رو فقط به‌صورت عدد بفرست.");
      }
      data.price = price;
      setSession_(message.from, "ADMIN_ADD_DESC", data);
      sendMessage_(
        chatId,
        "یک توضیح کوتاه بفرست یا روی «رد کردن» بزن.",
        skipCancelKeyboard_()
      );
      return;
    }

    case "ADMIN_ADD_DESC":
      data.description = text === "رد کردن" ? "" : text;
      setSession_(message.from, "ADMIN_ADD_TYPE", data);
      sendMessage_(
        chatId,
        "این محصول چطور تحویل داده می‌شه؟",
        {
          keyboard: [
            [{ text: "📦 ارسال فیزیکی" }],
            [{ text: "📁 ارسال فایل" }],
            [{ text: "💬 هماهنگی با فروشنده" }],
            [{ text: "❌ لغو عملیات" }]
          ],
          resize_keyboard: true,
          one_time_keyboard: true
        }
      );
      return;

    case "ADMIN_ADD_TYPE":
      if (text === "📦 ارسال فیزیکی") {
        data.deliveryType = APP.PRODUCT_TYPES.PHYSICAL;
      } else if (text === "📁 ارسال فایل") {
        data.deliveryType = APP.PRODUCT_TYPES.DIGITAL;
      } else if (text === "💬 هماهنگی با فروشنده") {
        data.deliveryType = APP.PRODUCT_TYPES.SERVICE;
      } else {
        return sendMessage_(chatId, "یکی از سه روش تحویل رو انتخاب کن.");
      }

      setSession_(message.from, "ADMIN_ADD_PHOTO", data);
      sendMessage_(
        chatId,
        "یک عکس برای نمایش محصول بفرست یا روی «رد کردن» بزن.",
        skipCancelKeyboard_()
      );
      return;

    case "ADMIN_ADD_PHOTO": {
      const photoId = getPhotoFileId_(message);
      if (!photoId && text !== "رد کردن") {
        return sendMessage_(chatId, "یک عکس بفرست یا روی «رد کردن» بزن.");
      }
      data.photoFileId = photoId || "";

      if (data.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
        setSession_(message.from, "ADMIN_ADD_STOCK", data);
        sendMessage_(chatId, "موجودی این محصول چندتاست؟", cancelKeyboard_());
      } else if (data.deliveryType === APP.PRODUCT_TYPES.DIGITAL) {
        setSession_(message.from, "ADMIN_ADD_DIGITAL_FILE", data);
        sendMessage_(chatId, "حالا فایل اصلی محصول رو بفرست.", cancelKeyboard_());
      } else {
        showProductPreview_(chatId, message.from, data);
      }
      return;
    }

    case "ADMIN_ADD_STOCK": {
      const stock = parseNumber_(text);
      if (stock === null || stock < 1) {
        return sendMessage_(chatId, "موجودی باید یک عدد بزرگ‌تر از صفر باشه.");
      }
      data.stock = stock;
      showProductPreview_(chatId, message.from, data);
      return;
    }

    case "ADMIN_ADD_DIGITAL_FILE": {
      const media = getAnyTelegramFile_(message);
      if (!media.fileId) {
        return sendMessage_(chatId, "فایل اصلی محصول رو بفرست. عکس، ویدئو، صدا یا Document قابل قبوله.");
      }
      data.digitalFileId = media.fileId;
      data.digitalFileType = media.fileType;
      data.stock = 999999;
      showProductPreview_(chatId, message.from, data);
      return;
    }

    case "ADMIN_ADD_PREVIEW":
      sendMessage_(chatId, "برای انتشار، روی «✅ انتشار» زیر پیش‌نمایش بزن یا «❌ لغو عملیات».");
      return;

    case "ADMIN_EDIT_PRICE": {
      const value = parseNumber_(text);
      if (value === null || value < 0) {
        return sendMessage_(chatId, "قیمت رو فقط به‌صورت عدد بفرست.");
      }
      updateProductField_(data.productId, "price", value);
      clearSession_(String(message.from.id));
      sendMessage_(chatId, "✅ قیمت تغییر کرد.");
      showAdminProductDetail_(chatId, data.productId);
      return;
    }

    case "ADMIN_EDIT_STOCK": {
      const value = parseNumber_(text);
      if (value === null || value < 0) {
        return sendMessage_(chatId, "موجودی رو فقط به‌صورت عدد بفرست.");
      }
      updateProductField_(data.productId, "stock", value);
      clearSession_(String(message.from.id));
      sendMessage_(chatId, "✅ موجودی تغییر کرد.");
      showAdminProductDetail_(chatId, data.productId);
      return;
    }

    case "ADMIN_SETTING_STORE_NAME":
      if (!text) return sendMessage_(chatId, "اسم فروشگاه رو بفرست.");
      setSetting_("STORE_NAME", text);
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ نام فروشگاه تغییر کرد.");
      return;

    case "ADMIN_SETTING_CARD":
      if (!text) return sendMessage_(chatId, "شماره کارت رو بفرست.");
      setSetting_("CARD_NUMBER", normalizeDigits_(text));
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ شماره کارت تغییر کرد.");
      return;

    case "ADMIN_SETTING_HOLDER":
      if (!text) return sendMessage_(chatId, "نام صاحب کارت رو بفرست.");
      setSetting_("CARD_HOLDER", text);
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ نام صاحب کارت تغییر کرد.");
      return;

    case "ADMIN_SETTING_SHIPPING": {
      const value = parseNumber_(text);
      if (value === null || value < 0) {
        return sendMessage_(chatId, "هزینه ارسال رو فقط به‌صورت عدد بفرست.");
      }
      setSetting_("SHIPPING_COST", String(value));
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ هزینه ارسال تغییر کرد.");
      return;
    }

    case "ADMIN_SETTING_WELCOME":
      if (!text) return sendMessage_(chatId, "پیام خوش‌آمدگویی رو بفرست.");
      setSetting_("WELCOME_TEXT", text);
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ پیام خوش‌آمدگویی تغییر کرد.");
      return;

    case "ADMIN_SETTING_SUPPORT":
      if (!text) return sendMessage_(chatId, "متن پشتیبانی (مثلاً شماره تماس) رو بفرست.");
      setSetting_("SUPPORT_TEXT", text === "رد کردن" ? "" : text);
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ متن پشتیبانی تغییر کرد.");
      return;

    case "ADMIN_SETTING_HOURS": {
      const nums = normalizeDigits_(text).match(/\d+/g);
      if (!nums || nums.length < 2 || Number(nums[0]) > 24 || Number(nums[1]) > 24) {
        return sendMessage_(chatId, "مثل این بفرست: 8 22");
      }
      setSetting_("WORK_START", String(Number(nums[0])));
      setSetting_("WORK_END", String(Number(nums[1])));
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ ساعت کاری تغییر کرد.");
      return;
    }

    case "ADMIN_SETTING_DISCOUNTS":
      setSetting_("DISCOUNT_CODES", text === "رد کردن" ? "" : normalizeDigits_(text).toUpperCase().replace(/\s+/g, ""));
      clearSession_(String(message.from.id));
      showAdminSettings_(chatId, "✅ کدهای تخفیف ذخیره شد.");
      return;

    case "ADMIN_REPLY":
      replyToCustomer_(message, data.userId);
      clearSession_(String(message.from.id));
      showAdminMenu_(chatId, "✅ پاسخ برای مشتری ارسال شد.");
      return;

    // ----- افزوده‌های دیجی‌تک -----
    case "ADMIN_QUOTE":
      setSvcQuote_(chatId, message.from, data.orderId, text);
      return;

    case "ADMIN_SEND_RESULT":
      sendSvcResult_(message, data.orderId);
      return;

    case "ADMIN_SVC_PRICE":
      saveSvcPriceFromAdmin_(message, data.serviceId, text);
      return;

    case "ADMIN_BROADCAST":
    case "ADMIN_BROADCAST_CONFIRM":
      previewBroadcast_(message);
      return;

    default:
      clearSession_(String(message.from.id));
      showAdminMenu_(chatId, "مرحله قبلی معتبر نبود و لغو شد.");
  }
}

function handleCustomerState_(message, session) {
  const chatId = String(message.chat.id);
  const text = String(message.text || "").trim();
  const data = session.data || {};

  switch (session.state) {
    case "CUSTOMER_QTY": {
      const quantity = parseNumber_(text);
      const product = getProductById_(data.productId);

      if (!product || !product.active) {
        clearSession_(String(message.from.id));
        return showCustomerMenu_(chatId, "این محصول دیگه در دسترس نیست.");
      }

      if (quantity === null || quantity < 1) {
        return sendMessage_(chatId, "تعداد رو فقط به‌صورت عدد بفرست.");
      }

      if (quantity > Number(product.stock)) {
        return sendMessage_(chatId, "موجودی این محصول فقط " + product.stock + " عدده.");
      }

      data.quantity = quantity;
      setSession_(message.from, "CUSTOMER_NAME", data);
      sendMessage_(chatId, "نام و نام خانوادگی تحویل‌گیرنده رو بفرست.", cancelKeyboard_());
      return;
    }

    case "CUSTOMER_NAME":
      if (!text) return sendMessage_(chatId, "نام و نام خانوادگی رو بفرست.");
      data.customerName = text;
      setSession_(message.from, "CUSTOMER_PHONE", data);
      sendMessage_(
        chatId,
        "شماره تماس رو بفرست یا از دکمه زیر استفاده کن.",
        {
          keyboard: [
            [{ text: "📱 ارسال شماره تماس", request_contact: true }],
            [{ text: "❌ لغو عملیات" }]
          ],
          resize_keyboard: true,
          one_time_keyboard: true
        }
      );
      return;

    case "CUSTOMER_PHONE": {
      const phone = message.contact && message.contact.phone_number
        ? message.contact.phone_number
        : normalizeDigits_(text);
      if (!phone) return sendMessage_(chatId, "شماره تماس رو بفرست.");
      data.phone = phone;
      const product = getProductById_(data.productId);
      if (!product) {
        clearSession_(String(message.from.id));
        return showCustomerMenu_(chatId, "این محصول دیگه در دسترس نیست.");
      }

      if (product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
        setSession_(message.from, "CUSTOMER_ADDRESS", data);
        sendMessage_(chatId, "آدرس کامل ارسال رو بفرست.", cancelKeyboard_());
      } else if (product.deliveryType === APP.PRODUCT_TYPES.SERVICE) {
        setSession_(message.from, "CUSTOMER_DETAILS", data);
        sendMessage_(chatId, "توضیحات درخواستت رو بفرست.", cancelKeyboard_());
      } else {
        data.address = "";
        data.details = "";
        askForReceipt_(chatId, message.from, data);
      }
      return;
    }

    case "CUSTOMER_ADDRESS":
      if (!text) return sendMessage_(chatId, "آدرس کامل رو بفرست.");
      data.address = text;
      data.details = "";
      askForReceipt_(chatId, message.from, data);
      return;

    case "CUSTOMER_DETAILS":
      if (!text) return sendMessage_(chatId, "توضیحات درخواست رو بفرست.");
      data.details = text;
      data.address = "";
      askForReceipt_(chatId, message.from, data);
      return;

    case "CUSTOMER_RECEIPT":
      handleReceipt_(message, data);
      return;

    case "CUSTOMER_SUPPORT":
      createSupportTicket_(message);
      clearSession_(String(message.from.id));
      showCustomerMenu_(chatId, "✅ پیامت برای پشتیبانی ارسال شد.");
      return;

    // ----- افزوده‌های دیجی‌تک -----
    case "CUSTOMER_SVC_FIELD":
      handleSvcFieldInput_(message, session);
      return;

    case "CUSTOMER_SVC_RECEIPT":
      if (message.photo || message.document) {
        handleSvcReceipt_(message, data.orderId);
      } else {
        sendMessage_(chatId, "سفارش " + data.orderId + " منتظر پرداخت است. لطفاً عکس رسید کارت‌به‌کارت را بفرستید.");
      }
      return;

    case "CUSTOMER_DISCOUNT":
      applyDiscount_(message, data.orderId, text);
      return;

    case "CUSTOMER_EXTRA_DOCS":
      handleExtraDoc_(message, data.orderId);
      return;

    case "CUSTOMER_SEARCH":
      if (!text) return sendMessage_(chatId, "اسم خدمت را به‌صورت متن بنویسید.");
      clearSession_(String(message.from.id));
      if (!searchServices_(chatId, text)) assistantReply_(chatId, text);
      return;

    case "CUSTOMER_AI":
      if (!text) return sendMessage_(chatId, "سؤالتان را به‌صورت متن بنویسید.");
      assistantReply_(chatId, text);
      return;

    default:
      clearSession_(String(message.from.id));
      showCustomerMenu_(chatId, "مرحله قبلی معتبر نبود و لغو شد.");
  }
}

function handleCallbackQuery_(query) {
  const data = String(query.data || "");
  const chatId = query.message ? String(query.message.chat.id) : String(query.from.id);
  const userId = String(query.from.id);
  const isAdmin = isAdmin_(userId);

  answerCallbackQuery_(query.id);

  if (data.indexOf("pp:") === 0) {
    showProductsPage_(chatId, Number(data.split(":")[1] || 0));
    return;
  }

  if (data.indexOf("view:") === 0) {
    showProductCard_(chatId, data.split(":")[1]);
    return;
  }

  if (data.indexOf("buy:") === 0) {
    startPurchase_(query.from, chatId, data.split(":")[1]);
    return;
  }

  // دکمه‌های مشتری بخش کافی‌نت
  if (handleCustomerCallback_(query, data, chatId, userId)) {
    return;
  }

  if (!isAdmin) {
    sendMessage_(chatId, "این گزینه فقط برای مدیر فروشگاهه.");
    return;
  }

  // دکمه‌های مدیر بخش کافی‌نت
  if (handleAdminCallback_(query, data, chatId)) {
    return;
  }

  if (data === "admin_add_confirm") {
    const session = getSession_(userId);
    if (!session || session.state !== "ADMIN_ADD_PREVIEW") {
      return sendMessage_(chatId, "اطلاعات محصول پیدا نشد. دوباره محصول رو اضافه کن.");
    }
    const productId = saveProduct_(session.data);
    clearSession_(userId);
    showAdminMenu_(chatId, "✅ محصول با موفقیت منتشر شد. کد محصول: " + productId);
    return;
  }

  if (data === "admin_add_cancel") {
    clearSession_(userId);
    showAdminMenu_(chatId, "افزودن محصول لغو شد.");
    return;
  }

  if (data.indexOf("ap:") === 0) {
    showAdminProductDetail_(chatId, data.split(":")[1]);
    return;
  }

  if (data.indexOf("atoggle:") === 0) {
    const id = data.split(":")[1];
    const product = getProductById_(id);
    if (!product) return sendMessage_(chatId, "محصول پیدا نشد.");
    updateProductField_(id, "active", !product.active);
    showAdminProductDetail_(chatId, id);
    return;
  }

  if (data.indexOf("aprice:") === 0) {
    const id = data.split(":")[1];
    setSession_(query.from, "ADMIN_EDIT_PRICE", { productId: id });
    sendMessage_(chatId, "قیمت جدید رو فقط به‌صورت عدد بفرست.", cancelKeyboard_());
    return;
  }

  if (data.indexOf("astock:") === 0) {
    const id = data.split(":")[1];
    setSession_(query.from, "ADMIN_EDIT_STOCK", { productId: id });
    sendMessage_(chatId, "موجودی جدید رو فقط به‌صورت عدد بفرست.", cancelKeyboard_());
    return;
  }

  if (data.indexOf("adelete:") === 0) {
    const id = data.split(":")[1];
    sendMessage_(
      chatId,
      "این محصول حذف بشه؟",
      {
        inline_keyboard: [[
          { text: "بله، حذف شود", callback_data: "adelconfirm:" + id },
          { text: "خیر", callback_data: "ap:" + id }
        ]]
      }
    );
    return;
  }

  if (data.indexOf("adelconfirm:") === 0) {
    const id = data.split(":")[1];
    deleteProduct_(id);
    sendMessage_(chatId, "✅ محصول حذف شد.");
    showAdminProducts_(chatId);
    return;
  }

  if (data.indexOf("ao:") === 0) {
    showAdminOrderDetail_(chatId, data.split(":")[1]);
    return;
  }

  if (data.indexOf("oconfirm:") === 0) {
    confirmOrder_(chatId, data.split(":")[1]);
    return;
  }

  if (data.indexOf("oreject:") === 0) {
    rejectOrder_(chatId, data.split(":")[1]);
    return;
  }

  if (data.indexOf("oship:") === 0) {
    const order = getOrderById_(data.split(":")[1]);
    if (!order) return sendMessage_(chatId, "سفارش پیدا نشد.");
    updateOrderStatus_(order.orderId, "shipped");
    sendMessage_(String(order.userId), "📦 سفارش " + order.orderId + " ارسال شد.");
    showAdminOrderDetail_(chatId, order.orderId);
    return;
  }

  if (data.indexOf("odone:") === 0) {
    const order = getOrderById_(data.split(":")[1]);
    if (!order) return sendMessage_(chatId, "سفارش پیدا نشد.");
    updateOrderStatus_(order.orderId, "completed");
    sendMessage_(String(order.userId), "✅ سفارش " + order.orderId + " تکمیل شد.");
    showAdminOrderDetail_(chatId, order.orderId);
    return;
  }

  if (data.indexOf("reply:") === 0) {
    const targetUserId = data.split(":")[1];
    setSession_(query.from, "ADMIN_REPLY", { userId: targetUserId });
    sendMessage_(chatId, "پاسخت رو بفرست. متن، عکس یا فایل قابل ارساله.", cancelKeyboard_());
    return;
  }

  if (data.indexOf("setting:") === 0) {
    startSettingEdit_(query.from, chatId, data.split(":")[1]);
  }
}

function showAdminMenu_(chatId, prefix) {
  const text = (prefix ? prefix + "\n\n" : "") +
    "از منوی پایین فروشگاه رو مدیریت کن.";

  sendMessage_(chatId, text, {
    keyboard: [
      [{ text: "🗂 سفارش خدمات" }, { text: "🧾 سفارش‌ها" }],
      [{ text: "💰 قیمت خدمات" }, { text: "📊 گزارش فروش" }],
      [{ text: "📈 آمار" }, { text: "📣 پیام همگانی" }],
      [{ text: "➕ افزودن محصول" }, { text: "🛍 محصولات من" }],
      [{ text: "💬 پیام مشتری‌ها" }, { text: "⚙️ تنظیمات فروشگاه" }],
      [{ text: "🧪 بررسی سلامت ربات" }, { text: "👁 منوی مشتری" }]
    ],
    resize_keyboard: true,
    is_persistent: true
  });
}

function showCustomerMenu_(chatId, prefix) {
  const storeName = getSetting_("STORE_NAME") || "فروشگاه";
  const welcome = getSetting_("WELCOME_TEXT") || "خوش اومدی.";
  const text = (prefix ? prefix + "\n\n" : "") +
    "🛍 " + storeName + "\n\n" + welcome + workHoursNotice_();

  sendMessage_(chatId, text, {
    keyboard: [
      [{ text: "🗂 خدمات کافی‌نت" }, { text: "🛍 محصولات" }],
      [{ text: "🔎 جستجو" }, { text: "🤖 دستیار" }],
      [{ text: "📎 ارسال مدارک برای سفارش" }],
      [{ text: "📦 سفارش‌های من" }, { text: "💬 پشتیبانی" }],
      [{ text: "❓ سؤالات متداول" }]
    ],
    resize_keyboard: true,
    is_persistent: true
  });
}

function showProductPreview_(chatId, from, data) {
  setSession_(from, "ADMIN_ADD_PREVIEW", data);

  const preview =
    "پیش‌نمایش محصول\n\n" +
    data.name + "\n" +
    "قیمت: " + formatMoney_(data.price) + "\n" +
    (data.description ? data.description + "\n" : "") +
    "روش تحویل: " + deliveryLabel_(data.deliveryType) +
    (data.deliveryType === APP.PRODUCT_TYPES.PHYSICAL
      ? "\nموجودی: " + data.stock
      : "");

  const markup = {
    inline_keyboard: [[
      { text: "✅ انتشار", callback_data: "admin_add_confirm" },
      { text: "❌ لغو", callback_data: "admin_add_cancel" }
    ]]
  };

  if (data.photoFileId) {
    sendPhoto_(chatId, data.photoFileId, preview, markup);
  } else {
    sendMessage_(chatId, preview, markup);
  }
}

function saveProduct_(data) {
  const id = "P" + Utilities.getUuid().replace(/-/g, "").slice(0, 8).toUpperCase();
  const now = new Date();
  const sheet = getSheet_(APP.SHEETS.PRODUCTS);

  sheet.appendRow([
    id,
    data.name,
    Number(data.price || 0),
    data.description || "",
    data.deliveryType,
    data.photoFileId || "",
    data.digitalFileId || "",
    data.digitalFileType || "",
    Number(data.stock || (data.deliveryType === APP.PRODUCT_TYPES.PHYSICAL ? 1 : 999999)),
    true,
    now,
    now
  ]);

  return id;
}

function showAdminProducts_(chatId) {
  const products = getAllProducts_();
  if (!products.length) {
    sendMessage_(chatId, "هنوز محصولی اضافه نکردی.");
    return;
  }

  const rows = products.slice(0, 40).map(function(product) {
    return [{
      text: (product.active ? "✅ " : "⛔ ") + product.name,
      callback_data: "ap:" + product.productId
    }];
  });

  sendMessage_(chatId, "محصول موردنظر رو انتخاب کن:", { inline_keyboard: rows });
}

function showAdminProductDetail_(chatId, productId) {
  const product = getProductById_(productId);
  if (!product) {
    sendMessage_(chatId, "محصول پیدا نشد.");
    return;
  }

  const text = productText_(product, true);
  const buttons = [
    [
      { text: product.active ? "⛔ غیرفعال کردن" : "✅ فعال کردن", callback_data: "atoggle:" + productId },
      { text: "💰 تغییر قیمت", callback_data: "aprice:" + productId }
    ]
  ];

  if (product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
    buttons.push([{ text: "📦 تغییر موجودی", callback_data: "astock:" + productId }]);
  }

  buttons.push([{ text: "🗑 حذف محصول", callback_data: "adelete:" + productId }]);

  if (product.photoFileId) {
    sendPhoto_(chatId, product.photoFileId, text, { inline_keyboard: buttons });
  } else {
    sendMessage_(chatId, text, { inline_keyboard: buttons });
  }
}

function showProductsPage_(chatId, page) {
  const products = getAllProducts_().filter(function(product) {
    return product.active && (
      product.deliveryType !== APP.PRODUCT_TYPES.PHYSICAL || Number(product.stock) > 0
    );
  });

  if (!products.length) {
    sendMessage_(chatId, "در حال حاضر محصول فعالی برای نمایش وجود نداره.\nخدمات کافی‌نت را از «🗂 خدمات کافی‌نت» ببینید.");
    return;
  }

  const pageSize = 8;
  const totalPages = Math.ceil(products.length / pageSize);
  const safePage = Math.max(0, Math.min(Number(page || 0), totalPages - 1));
  const start = safePage * pageSize;
  const selected = products.slice(start, start + pageSize);

  const keyboard = selected.map(function(product) {
    return [{
      text: product.name + " | " + formatMoney_(product.price),
      callback_data: "view:" + product.productId
    }];
  });

  const nav = [];
  if (safePage > 0) nav.push({ text: "◀️ قبلی", callback_data: "pp:" + (safePage - 1) });
  if (safePage < totalPages - 1) nav.push({ text: "بعدی ▶️", callback_data: "pp:" + (safePage + 1) });
  if (nav.length) keyboard.push(nav);

  sendMessage_(
    chatId,
    "محصول موردنظرت رو انتخاب کن:\nصفحه " + (safePage + 1) + " از " + totalPages,
    { inline_keyboard: keyboard }
  );
}

function showProductCard_(chatId, productId) {
  const product = getProductById_(productId);
  if (!product || !product.active) {
    sendMessage_(chatId, "این محصول در دسترس نیست.");
    return;
  }

  const markup = {
    inline_keyboard: [[
      { text: "🛒 خرید این محصول", callback_data: "buy:" + productId }
    ]]
  };

  const text = productText_(product, false);
  if (product.photoFileId) {
    sendPhoto_(chatId, product.photoFileId, text, markup);
  } else {
    sendMessage_(chatId, text, markup);
  }
}

function startPurchase_(from, chatId, productId) {
  const product = getProductById_(productId);
  if (!product || !product.active) {
    sendMessage_(chatId, "این محصول در دسترس نیست.");
    return;
  }

  if (product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL && Number(product.stock) < 1) {
    sendMessage_(chatId, "این محصول فعلاً ناموجوده.");
    return;
  }

  const data = { productId: productId, quantity: 1 };
  if (product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
    setSession_(from, "CUSTOMER_QTY", data);
    sendMessage_(chatId, "چند عدد می‌خوای؟", cancelKeyboard_());
  } else {
    setSession_(from, "CUSTOMER_NAME", data);
    sendMessage_(chatId, "نام و نام خانوادگی رو بفرست.", cancelKeyboard_());
  }
}

function askForReceipt_(chatId, from, data) {
  const product = getProductById_(data.productId);
  const quantity = Number(data.quantity || 1);
  const subtotal = Number(product.price) * quantity;
  const shipping = product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL
    ? Number(getSetting_("SHIPPING_COST") || 0)
    : 0;
  const total = subtotal + shipping;

  data.subtotal = subtotal;
  data.shipping = shipping;
  data.total = total;
  setSession_(from, "CUSTOMER_RECEIPT", data);

  const paymentText =
    "خلاصه سفارش\n\n" +
    "محصول: " + product.name + "\n" +
    "تعداد: " + quantity + "\n" +
    "مبلغ محصول: " + formatMoney_(subtotal) + "\n" +
    (shipping ? "هزینه ارسال: " + formatMoney_(shipping) + "\n" : "") +
    "مبلغ نهایی: " + formatMoney_(total) + "\n\n" +
    "شماره کارت: " + (getSetting_("CARD_NUMBER") || "تنظیم نشده") + "\n" +
    "به نام: " + (getSetting_("CARD_HOLDER") || "تنظیم نشده") + "\n\n" +
    "بعد از پرداخت، عکس یا فایل رسید رو همینجا بفرست.";

  sendMessage_(chatId, paymentText, cancelKeyboard_());
}

function handleReceipt_(message, data) {
  const chatId = String(message.chat.id);
  const photoId = getPhotoFileId_(message);
  const documentId = getDocumentFileId_(message);

  if (!photoId && !documentId) {
    sendMessage_(chatId, "رسید رو به‌صورت عکس یا فایل بفرست.");
    return;
  }

  const product = getProductById_(data.productId);
  if (!product || !product.active) {
    clearSession_(String(message.from.id));
    showCustomerMenu_(chatId, "این محصول دیگه در دسترس نیست.");
    return;
  }

  if (product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
    const available = Number(product.stock || 0);
    if (available < Number(data.quantity || 1)) {
      clearSession_(String(message.from.id));
      showCustomerMenu_(chatId, "موجودی محصول تغییر کرده و برای این تعداد کافی نیست.");
      return;
    }
    updateProductField_(product.productId, "stock", available - Number(data.quantity || 1));
  }

  const orderId = createOrder_(message, data, product, photoId || documentId, photoId ? "photo" : "document");
  clearSession_(String(message.from.id));
  showCustomerMenu_(
    chatId,
    "✅ سفارش ثبت شد.\nکد سفارش: " + orderId + "\nبعد از بررسی رسید، نتیجه برات ارسال می‌شه."
  );

  notifyAdminAboutOrder_(orderId);
}

function createOrder_(message, data, product, receiptFileId, receiptType) {
  const orderId = "O" + Utilities.formatDate(new Date(), DT.TZ, "yyMMddHHmmss") +
    Math.floor(100 + Math.random() * 900);
  const now = new Date();
  const username = message.from && message.from.username ? message.from.username : "";

  getSheet_(APP.SHEETS.ORDERS).appendRow([
    orderId,
    String(message.from.id),
    username,
    data.customerName || "",
    data.phone || "",
    data.address || "",
    data.details || "",
    product.productId,
    product.name,
    product.deliveryType,
    Number(data.quantity || 1),
    Number(data.subtotal || 0),
    Number(data.shipping || 0),
    Number(data.total || 0),
    receiptFileId,
    receiptType,
    "pending",
    now,
    now
  ]);

  return orderId;
}

function notifyAdminAboutOrder_(orderId) {
  const adminId = getSetting_("ADMIN_ID");
  const order = getOrderById_(orderId);
  if (!adminId || !order) return;

  const text = orderText_(order);
  const markup = {
    inline_keyboard: [[
      { text: "✅ تأیید پرداخت", callback_data: "oconfirm:" + orderId },
      { text: "❌ رد رسید", callback_data: "oreject:" + orderId }
    ]]
  };

  sendMessage_(adminId, text, markup);

  if (order.receiptType === "photo") {
    sendPhoto_(adminId, order.receiptFileId, "رسید سفارش " + orderId);
  } else {
    sendDocument_(adminId, order.receiptFileId, "رسید سفارش " + orderId);
  }
}

function showAdminOrders_(chatId) {
  const orders = getAllOrders_();
  if (!orders.length) {
    sendMessage_(chatId, "هنوز سفارش محصولی ثبت نشده. سفارش‌های خدمات کافی‌نت در «🗂 سفارش خدمات» هستند.");
    return;
  }

  const keyboard = orders.slice(-20).reverse().map(function(order) {
    return [{
      text: statusEmoji_(order.status) + " " + order.orderId + " | " + order.productName,
      callback_data: "ao:" + order.orderId
    }];
  });

  sendMessage_(chatId, "آخرین سفارش‌ها:", { inline_keyboard: keyboard });
}

function showAdminOrderDetail_(chatId, orderId) {
  const order = getOrderById_(orderId);
  if (!order) return sendMessage_(chatId, "سفارش پیدا نشد.");

  const buttons = [];
  if (order.status === "pending") {
    buttons.push([
      { text: "✅ تأیید پرداخت", callback_data: "oconfirm:" + orderId },
      { text: "❌ رد رسید", callback_data: "oreject:" + orderId }
    ]);
  }
  if (order.status === "confirmed" && order.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
    buttons.push([{ text: "📦 ارسال شد", callback_data: "oship:" + orderId }]);
  }
  if (["confirmed", "shipped"].indexOf(order.status) !== -1) {
    buttons.push([{ text: "✅ تکمیل سفارش", callback_data: "odone:" + orderId }]);
  }
  buttons.push([{ text: "💬 پیام به مشتری", callback_data: "reply:" + order.userId }]);

  sendMessage_(chatId, orderText_(order), { inline_keyboard: buttons });
}

function confirmOrder_(chatId, orderId) {
  const order = getOrderById_(orderId);
  if (!order) return sendMessage_(chatId, "سفارش پیدا نشد.");
  if (order.status !== "pending") return showAdminOrderDetail_(chatId, orderId);

  const product = getProductById_(order.productId);
  if (order.deliveryType === APP.PRODUCT_TYPES.DIGITAL) {
    if (!product || !product.digitalFileId) {
      sendMessage_(chatId, "فایل دیجیتال این محصول پیدا نشد. اول محصول رو بررسی کن.");
      return;
    }

    sendStoredMedia_(
      String(order.userId),
      product.digitalFileId,
      product.digitalFileType,
      "✅ پرداخت سفارش " + orderId + " تأیید شد. فایل محصولت اینجاست."
    );
    updateOrderStatus_(orderId, "completed");
    sendMessage_(chatId, "✅ پرداخت تأیید و فایل برای مشتری ارسال شد.");
  } else {
    updateOrderStatus_(orderId, "confirmed");
    sendMessage_(
      String(order.userId),
      "✅ پرداخت سفارش " + orderId + " تأیید شد."
    );
    sendMessage_(chatId, "✅ پرداخت تأیید شد.");
  }

  showAdminOrderDetail_(chatId, orderId);
}

function rejectOrder_(chatId, orderId) {
  const order = getOrderById_(orderId);
  if (!order) return sendMessage_(chatId, "سفارش پیدا نشد.");
  if (order.status !== "pending") return showAdminOrderDetail_(chatId, orderId);

  updateOrderStatus_(orderId, "rejected");

  if (order.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
    const product = getProductById_(order.productId);
    if (product) {
      updateProductField_(product.productId, "stock", Number(product.stock) + Number(order.quantity));
    }
  }

  sendMessage_(
    String(order.userId),
    "❌ رسید سفارش " + orderId + " تأیید نشد. برای بررسی بیشتر با پشتیبانی در ارتباط باش."
  );
  sendMessage_(chatId, "رسید رد شد و به مشتری اطلاع داده شد.");
  showAdminOrderDetail_(chatId, orderId);
}

function showCustomerOrders_(chatId, userId) {
  const orders = getAllOrders_().filter(function(order) {
    return String(order.userId) === String(userId);
  });
  const svcOrders = readTable_(APP.SHEETS.SVC_ORDERS).filter(function(o) {
    return String(o.user_id) === String(userId);
  });

  if (!orders.length && !svcOrders.length) {
    sendMessage_(chatId, "هنوز سفارشی ثبت نکردی.");
    return;
  }

  const parts = [];
  svcOrders.slice(-8).reverse().forEach(function(o) {
    parts.push(svcStatusEmoji_(o.status) + " " + o.order_id + "\n" +
      o.service_title + "\n" +
      "مبلغ: " + (Number(o.amount) ? formatMoney_(o.amount) : "—") + "\n" +
      "وضعیت: " + svcStatusLabel_(o.status));
  });
  orders.slice(-5).reverse().forEach(function(order) {
    parts.push(statusEmoji_(order.status) + " " + order.orderId + "\n" +
      order.productName + "\n" +
      "وضعیت: " + statusLabel_(order.status));
  });

  const buttons = [];
  const waiting = svcOrders.filter(function(o) { return o.status === "awaiting_payment"; }).slice(-3);
  waiting.forEach(function(o) {
    buttons.push([{ text: "🧾 فاکتور " + o.order_id, callback_data: "inv:" + o.order_id }]);
  });

  sendMessage_(chatId, "آخرین سفارش‌های شما:\n\n" + parts.join("\n\n") +
    "\n\nبرای پیگیری، کد سفارش (مثل DT123456) را بفرستید.",
    buttons.length ? { inline_keyboard: buttons } : null);
}

function createSupportTicket_(message) {
  const type = message.photo ? "photo" : message.document ? "document" : "text";
  const fileId = getPhotoFileId_(message) || getDocumentFileId_(message) || "";
  const text = String(message.text || message.caption || "");
  const ticketId = "T" + Utilities.getUuid().replace(/-/g, "").slice(0, 8).toUpperCase();
  const username = message.from && message.from.username ? message.from.username : "";

  getSheet_(APP.SHEETS.SUPPORT).appendRow([
    ticketId,
    String(message.from.id),
    username,
    type,
    text,
    fileId,
    "open",
    new Date()
  ]);

  const adminId = getSetting_("ADMIN_ID");
  if (!adminId) return;

  sendMessage_(
    adminId,
    "💬 پیام جدید از مشتری\n\n" +
    "شناسه: " + message.from.id + "\n" +
    "نام: " + (message.from.first_name || "") + "\n" +
    "نام کاربری: " + (username ? "@" + username : "ندارد") +
    (text ? "\n\nپیام:\n" + text : ""),
    { inline_keyboard: [[{ text: "پاسخ به مشتری", callback_data: "reply:" + message.from.id }]] }
  );

  if (type === "photo") {
    sendPhoto_(adminId, fileId, "فایل ضمیمه پیام مشتری");
  } else if (type === "document") {
    sendDocument_(adminId, fileId, "فایل ضمیمه پیام مشتری");
  }
}

function replyToCustomer_(message, targetUserId) {
  const result = telegramRequest_("copyMessage", {
    chat_id: String(targetUserId),
    from_chat_id: String(message.chat.id),
    message_id: message.message_id
  });

  if (!result.ok && message.text) {
    sendMessage_(String(targetUserId), message.text);
  }
}

function showSupportSummary_(chatId) {
  const sheet = getSheet_(APP.SHEETS.SUPPORT);
  if (sheet.getLastRow() < 2) {
    sendMessage_(chatId, "هنوز پیامی از مشتری‌ها دریافت نشده.");
    return;
  }

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  const openCount = values.filter(function(row) { return row[6] === "open"; }).length;
  const last = values.slice(-5).reverse().map(function(row) {
    return "• " + row[1] + (row[2] ? " (@" + row[2] + ")" : "") + ": " + truncate_(row[4] || "(" + row[3] + ")", 80);
  }).join("\n");
  sendMessage_(chatId, "تعداد پیام‌های ثبت‌شده: " + values.length + "\nپیام‌های باز: " + openCount +
    (last ? "\n\nآخرین پیام‌ها:\n" + last : ""));
}

function showAdminSettings_(chatId, prefix) {
  const text = (prefix ? prefix + "\n\n" : "") +
    "تنظیمات فعلی\n\n" +
    "نام فروشگاه: " + getSetting_("STORE_NAME") + "\n" +
    "شماره کارت: " + (getSetting_("CARD_NUMBER") || "ثبت نشده") + "\n" +
    "نام صاحب کارت: " + (getSetting_("CARD_HOLDER") || "ثبت نشده") + "\n" +
    "هزینه ارسال: " + formatMoney_(Number(getSetting_("SHIPPING_COST") || 0)) + "\n" +
    "پشتیبانی: " + (getSetting_("SUPPORT_TEXT") || "ثبت نشده") + "\n" +
    "ساعت کاری: " + workStart_() + " تا " + workEnd_() + "\n" +
    "کدهای تخفیف: " + (getSetting_("DISCOUNT_CODES") || "ندارد") + "\n" +
    "پاک‌کردن مدارک بعد از اتمام کار: " + (deleteDocsOnDone_() ? "روشن ✅" : "خاموش ⛔");

  sendMessage_(chatId, text, {
    inline_keyboard: [
      [{ text: "نام فروشگاه", callback_data: "setting:name" }, { text: "پیام خوش‌آمدگویی", callback_data: "setting:welcome" }],
      [{ text: "شماره کارت", callback_data: "setting:card" }, { text: "نام صاحب کارت", callback_data: "setting:holder" }],
      [{ text: "هزینه ارسال", callback_data: "setting:shipping" }, { text: "متن پشتیبانی", callback_data: "setting:support" }],
      [{ text: "ساعت کاری", callback_data: "setting:hours" }, { text: "کدهای تخفیف", callback_data: "setting:discounts" }],
      [{ text: "پاک‌کردن مدارک: روشن/خاموش", callback_data: "setting:deldocs" }]
    ]
  });
}

function startSettingEdit_(from, chatId, key) {
  if (key === "deldocs") {
    setSetting_("DELETE_DOCS_ON_DONE", deleteDocsOnDone_() ? "false" : "true");
    showAdminSettings_(chatId, "✅ تغییر کرد.");
    return;
  }

  const map = {
    name: ["ADMIN_SETTING_STORE_NAME", "اسم جدید فروشگاه رو بفرست."],
    card: ["ADMIN_SETTING_CARD", "شماره کارت جدید رو بفرست."],
    holder: ["ADMIN_SETTING_HOLDER", "نام صاحب کارت رو بفرست."],
    shipping: ["ADMIN_SETTING_SHIPPING", "هزینه ارسال جدید رو فقط به‌صورت عدد بفرست."],
    welcome: ["ADMIN_SETTING_WELCOME", "پیام خوش‌آمدگویی جدید رو بفرست."],
    support: ["ADMIN_SETTING_SUPPORT", "متن پشتیبانی رو بفرست (مثلاً «پشتیبانی: 0914...»). برای خالی کردن «رد کردن»."],
    hours: ["ADMIN_SETTING_HOURS", "ساعت شروع و پایان کار رو بفرست، مثل: 8 22"],
    discounts: ["ADMIN_SETTING_DISCOUNTS", "کدهای تخفیف رو این‌طور بفرست: DIGI10:10,WELCOME:15\n(کد:درصد). برای حذف همه «رد کردن»."]
  };

  if (!map[key]) return;
  setSession_(from, map[key][0], {});
  const keyboard = ["support", "discounts"].indexOf(key) !== -1 ? skipCancelKeyboard_() : cancelKeyboard_();
  sendMessage_(chatId, map[key][1], keyboard);
}

function showHealthCheck_(chatId) {
  const checks = [];
  checks.push(getBotToken_() ? "✅ توکن ربات" : "❌ توکن ربات");
  let url = "";
  try { url = ScriptApp.getService().getUrl(); } catch (e) { url = ""; }
  checks.push(url ? "✅ Web App" : "❌ Web App");
  checks.push(getSetting_("ADMIN_ID") ? "✅ مدیر فروشگاه" : "❌ مدیر فروشگاه");
  checks.push(getSetting_("CARD_NUMBER") ? "✅ اطلاعات پرداخت" : "❌ اطلاعات پرداخت");
  Object.keys(APP.SHEETS).forEach(function(k) {
    let ok = false;
    try { ok = !!getSheet_(APP.SHEETS[k]); } catch (e) { ok = false; }
    checks.push((ok ? "✅ " : "❌ ") + "شیت " + APP.SHEETS[k]);
  });
  checks.push("✅ خدمات کافی‌نت: " + SERVICES.length + " خدمت در " + CATEGORIES.length + " دسته");
  const triggers = ScriptApp.getProjectTriggers().filter(function(t) {
    return t.getHandlerFunction() === "digitechHousekeeping";
  });
  checks.push(triggers.length ? "✅ یادآوری و پاک‌سازی خودکار" : "⚪️ یادآوری خودکار (از منوی شیت فعال کنید)");
  const wh = telegramRequest_("getWebhookInfo", {});
  if (wh.ok && wh.result) {
    checks.push("ℹ️ پیام‌های در صف تلگرام: " + (wh.result.pending_update_count || 0));
  }
  sendMessage_(chatId, "وضعیت ربات\n\n" + checks.join("\n"));
}

// ===================== دیتابیس =====================

function getDatabase_() {
  if (MEMO_.db) return MEMO_.db;
  const id = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  MEMO_.db = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  return MEMO_.db;
}

function getSheet_(name) {
  if (MEMO_.sheets[name]) return MEMO_.sheets[name];
  const sheet = getDatabase_().getSheetByName(name);
  if (!sheet) throw new Error("Sheet not found: " + name + " — از منوی شیت «۱. ساخت دیتابیس» را دوباره بزنید.");
  MEMO_.sheets[name] = sheet;
  return sheet;
}

function ensureSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    const current = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length)).getValues()[0];
    headers.forEach(function(header, index) {
      if (!current[index]) sheet.getRange(1, index + 1).setValue(header);
    });
  }

  sheet.setFrozenRows(1);
  return sheet;
}

function styleSheets_() {
  Object.keys(APP.SHEETS).forEach(function(key) {
    const sheet = getSheet_(APP.SHEETS[key]);
    const lastColumn = Math.max(1, sheet.getLastColumn());
    sheet.getRange(1, 1, 1, lastColumn).setFontWeight("bold");
    sheet.autoResizeColumns(1, lastColumn);
  });
}

// تنظیمات: یک بار در هر اجرا از شیت خوانده می‌شود (و ۵ دقیقه در Cache)
function loadSettings_() {
  if (MEMO_.settings) return MEMO_.settings;
  const cache = CacheService.getScriptCache();
  const cached = cache.get("settings_v2");
  if (cached) {
    try {
      MEMO_.settings = JSON.parse(cached);
      return MEMO_.settings;
    } catch (e) {}
  }
  const map = {};
  const sheet = getSheet_(APP.SHEETS.SETTINGS);
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().forEach(function(row) {
      if (row[0] !== "" && map[String(row[0])] === undefined) map[String(row[0])] = row[1];
    });
  }
  MEMO_.settings = map;
  cache.put("settings_v2", JSON.stringify(map), 300);
  return map;
}

function getSetting_(key) {
  const value = loadSettings_()[key];
  return value === undefined || value === null ? "" : String(value);
}

function setSetting_(key, value) {
  const sheet = getSheet_(APP.SHEETS.SETTINGS);
  let done = false;
  if (sheet.getLastRow() >= 2) {
    const keys = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0]) === String(key)) {
        sheet.getRange(i + 2, 2).setValue(value);
        done = true;
        break;
      }
    }
  }
  if (!done) sheet.appendRow([key, value]);
  const map = loadSettings_();
  map[key] = value;
  CacheService.getScriptCache().remove("settings_v2");
}

// جلسه‌ها: Cache برای سرعت + شیت Sessions برای ماندگاری. ردیف هر کاربر ثابت می‌ماند (حذف نمی‌شود).
function getSession_(userId) {
  userId = String(userId);
  const rec = getSessionRecord_(userId);
  if (!rec || !rec.state) return null;
  return { rowNumber: rec.rowNumber, state: rec.state, data: rec.data || {} };
}

function getSessionRecord_(userId) {
  if (MEMO_.sessions[userId] !== undefined) return MEMO_.sessions[userId];
  const cache = CacheService.getScriptCache();
  const cached = cache.get("sess_" + userId);
  if (cached) {
    try {
      const rec = JSON.parse(cached);
      MEMO_.sessions[userId] = rec;
      return rec;
    } catch (e) {}
  }
  let rec = null;
  const sheet = getSheet_(APP.SHEETS.SESSIONS);
  if (sheet.getLastRow() >= 2) {
    const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 6).getValues();
    for (let i = 0; i < values.length; i++) {
      if (String(values[i][0]) === userId) {
        let data = {};
        try { data = JSON.parse(values[i][4] || "{}"); } catch (e) { data = {}; }
        rec = { rowNumber: i + 2, state: String(values[i][3] || ""), data: data };
        break;
      }
    }
  }
  MEMO_.sessions[userId] = rec;
  putSessionCache_(userId, rec || { rowNumber: 0, state: "", data: {} });
  return rec;
}

function putSessionCache_(userId, rec) {
  const json = JSON.stringify(rec);
  if (json.length < 90000) {
    CacheService.getScriptCache().put("sess_" + userId, json, 21600);
  } else {
    CacheService.getScriptCache().remove("sess_" + userId);
  }
}

function setSession_(from, state, data) {
  writeSession_(String(from.id), from.username || "", from.first_name || "", state, data);
}

function setSessionById_(userId, state, data) {
  writeSession_(String(userId), "", "", state, data);
}

function writeSession_(userId, username, firstName, state, data) {
  const sheet = getSheet_(APP.SHEETS.SESSIONS);
  const existing = getSessionRecord_(userId);
  const json = JSON.stringify(data || {});
  const row = [userId, username, firstName, state, json, new Date()];
  let rowNumber = existing && existing.rowNumber ? existing.rowNumber : 0;

  if (rowNumber) {
    // ستون نام کاربری/نام را اگر خالی آمده دست نمی‌زنیم
    if (!username && !firstName) {
      sheet.getRange(rowNumber, 4, 1, 3).setValues([[state, json, new Date()]]);
    } else {
      sheet.getRange(rowNumber, 1, 1, 6).setValues([row]);
    }
  } else {
    sheet.appendRow(row);
    rowNumber = sheet.getLastRow();
  }
  const rec = { rowNumber: rowNumber, state: state, data: data || {} };
  MEMO_.sessions[userId] = rec;
  putSessionCache_(userId, rec);
}

function clearSession_(userId) {
  userId = String(userId);
  const rec = getSessionRecord_(userId);
  if (!rec || !rec.rowNumber || !rec.state) return;
  getSheet_(APP.SHEETS.SESSIONS).getRange(rec.rowNumber, 4, 1, 3).setValues([["", "{}", new Date()]]);
  const cleared = { rowNumber: rec.rowNumber, state: "", data: {} };
  MEMO_.sessions[userId] = cleared;
  putSessionCache_(userId, cleared);
}

function getAllProducts_() {
  const sheet = getSheet_(APP.SHEETS.PRODUCTS);
  if (sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 12).getValues();
  return values.map(productFromRow_);
}

function getProductById_(productId) {
  return getAllProducts_().find(function(product) {
    return String(product.productId) === String(productId);
  }) || null;
}

function productFromRow_(row, index) {
  return {
    rowNumber: (index || 0) + 2,
    productId: String(row[0] || ""),
    name: String(row[1] || ""),
    price: Number(row[2] || 0),
    description: String(row[3] || ""),
    deliveryType: String(row[4] || ""),
    photoFileId: String(row[5] || ""),
    digitalFileId: String(row[6] || ""),
    digitalFileType: String(row[7] || "document"),
    stock: Number(row[8] || 0),
    active: row[9] === true || String(row[9]).toLowerCase() === "true",
    createdAt: row[10],
    updatedAt: row[11]
  };
}

function updateProductField_(productId, field, value) {
  const sheet = getSheet_(APP.SHEETS.PRODUCTS);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const columnMap = {
    price: "price",
    stock: "stock",
    active: "active"
  };
  const header = columnMap[field];
  if (!header) throw new Error("Unsupported product field: " + field);

  const product = getProductById_(productId);
  if (!product) throw new Error("Product not found");
  const column = headers.indexOf(header) + 1;
  sheet.getRange(product.rowNumber, column).setValue(value);
  sheet.getRange(product.rowNumber, headers.indexOf("updated_at") + 1).setValue(new Date());
}

function deleteProduct_(productId) {
  const product = getProductById_(productId);
  if (!product) return;
  getSheet_(APP.SHEETS.PRODUCTS).deleteRow(product.rowNumber);
}

function getAllOrders_() {
  const sheet = getSheet_(APP.SHEETS.ORDERS);
  if (sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 19).getValues();
  return values.map(orderFromRow_);
}

function getOrderById_(orderId) {
  return getAllOrders_().find(function(order) {
    return String(order.orderId) === String(orderId);
  }) || null;
}

function orderFromRow_(row, index) {
  return {
    rowNumber: (index || 0) + 2,
    orderId: String(row[0] || ""),
    userId: String(row[1] || ""),
    username: String(row[2] || ""),
    customerName: String(row[3] || ""),
    phone: String(row[4] || ""),
    address: String(row[5] || ""),
    details: String(row[6] || ""),
    productId: String(row[7] || ""),
    productName: String(row[8] || ""),
    deliveryType: String(row[9] || ""),
    quantity: Number(row[10] || 1),
    subtotal: Number(row[11] || 0),
    shipping: Number(row[12] || 0),
    total: Number(row[13] || 0),
    receiptFileId: String(row[14] || ""),
    receiptType: String(row[15] || ""),
    status: String(row[16] || ""),
    createdAt: row[17],
    updatedAt: row[18]
  };
}

function updateOrderStatus_(orderId, status) {
  const order = getOrderById_(orderId);
  if (!order) return;
  const sheet = getSheet_(APP.SHEETS.ORDERS);
  sheet.getRange(order.rowNumber, 17).setValue(status);
  sheet.getRange(order.rowNumber, 19).setValue(new Date());
}

// جدول عمومی (برای شیت‌های جدید): ردیف‌ها به شکل شیء با نام ستون‌ها
function tableHeaders_(name) {
  if (MEMO_.headers[name]) return MEMO_.headers[name];
  const sheet = getSheet_(name);
  const lastCol = sheet.getLastColumn();
  const headers = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  MEMO_.headers[name] = headers;
  return headers;
}

function readTable_(name) {
  const sheet = getSheet_(name);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const headers = tableHeaders_(name);
  return sheet.getRange(2, 1, last - 1, headers.length).getValues().map(function(row, i) {
    const obj = { _row: i + 2 };
    headers.forEach(function(h, j) { obj[h] = row[j]; });
    return obj;
  });
}

function appendObject_(name, obj) {
  const headers = tableHeaders_(name);
  getSheet_(name).appendRow(headers.map(function(h) {
    return obj[h] === undefined || obj[h] === null ? "" : obj[h];
  }));
}

function updateObject_(name, rowNumber, patch) {
  const sheet = getSheet_(name);
  const headers = tableHeaders_(name);
  const range = sheet.getRange(rowNumber, 1, 1, headers.length);
  const row = range.getValues()[0];
  Object.keys(patch).forEach(function(k) {
    const c = headers.indexOf(k);
    if (c >= 0) row[c] = patch[k];
  });
  range.setValues([row]);
}

function productText_(product, adminMode) {
  let text = product.name + "\n\n" +
    "قیمت: " + formatMoney_(product.price) + "\n" +
    (product.description ? product.description + "\n" : "") +
    "روش تحویل: " + deliveryLabel_(product.deliveryType);

  if (product.deliveryType === APP.PRODUCT_TYPES.PHYSICAL) {
    text += "\nموجودی: " + product.stock;
  }

  if (adminMode) {
    text += "\nوضعیت: " + (product.active ? "فعال" : "غیرفعال") +
      "\nکد: " + product.productId;
  }

  return text;
}

function orderText_(order) {
  return "🧾 سفارش جدید\n\n" +
    "کد: " + order.orderId + "\n" +
    "محصول: " + order.productName + "\n" +
    "تعداد: " + order.quantity + "\n" +
    "مبلغ: " + formatMoney_(order.total) + "\n" +
    "مشتری: " + order.customerName + "\n" +
    "تلفن: " + order.phone +
    (order.address ? "\nآدرس: " + order.address : "") +
    (order.details ? "\nتوضیحات: " + order.details : "") +
    "\nوضعیت: " + statusLabel_(order.status);
}

function deliveryLabel_(type) {
  if (type === APP.PRODUCT_TYPES.PHYSICAL) return "ارسال فیزیکی";
  if (type === APP.PRODUCT_TYPES.DIGITAL) return "ارسال فایل";
  return "هماهنگی با فروشنده";
}

function statusLabel_(status) {
  const labels = {
    pending: "در انتظار بررسی پرداخت",
    confirmed: "پرداخت تأیید شده",
    shipped: "ارسال شده",
    completed: "تکمیل شده",
    rejected: "رد شده"
  };
  return labels[status] || status;
}

function statusEmoji_(status) {
  const map = {
    pending: "⏳",
    confirmed: "✅",
    shipped: "📦",
    completed: "🏁",
    rejected: "❌"
  };
  return map[status] || "•";
}

function parseNumber_(value) {
  const normalized = normalizeDigits_(value)
    .replace(/[٬,\s]/g, "")
    .replace(/[^0-9.-]/g, "");
  if (!normalized || !/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function normalizeDigits_(value) {
  return String(value || "")
    .replace(/[۰-۹]/g, function(d) { return "۰۱۲۳۴۵۶۷۸۹".indexOf(d); })
    .replace(/[٠-٩]/g, function(d) { return "٠١٢٣٤٥٦٧٨٩".indexOf(d); });
}

function formatMoney_(value) {
  const number = Math.round(Number(value || 0));
  return String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
    " " + (getSetting_("CURRENCY") || "تومان");
}

function isAdmin_(userId) {
  const adminId = getSetting_("ADMIN_ID");
  return !!adminId && String(adminId) === String(userId);
}

function generateClaimCode_() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function getPhotoFileId_(message) {
  if (!message.photo || !message.photo.length) return "";
  return String(message.photo[message.photo.length - 1].file_id || "");
}

function getDocumentFileId_(message) {
  return message.document ? String(message.document.file_id || "") : "";
}


function getAnyTelegramFile_(message) {
  const photoId = getPhotoFileId_(message);
  if (photoId) return { fileId: photoId, fileType: "photo" };
  if (message.document) return { fileId: String(message.document.file_id || ""), fileType: "document" };
  if (message.video) return { fileId: String(message.video.file_id || ""), fileType: "video" };
  if (message.audio) return { fileId: String(message.audio.file_id || ""), fileType: "audio" };
  if (message.voice) return { fileId: String(message.voice.file_id || ""), fileType: "voice" };
  return { fileId: "", fileType: "" };
}

function sendStoredMedia_(chatId, fileId, fileType, caption) {
  const methodMap = {
    photo: ["sendPhoto", "photo"],
    video: ["sendVideo", "video"],
    audio: ["sendAudio", "audio"],
    voice: ["sendVoice", "voice"],
    document: ["sendDocument", "document"]
  };
  const config = methodMap[fileType] || methodMap.document;
  const payload = { chat_id: String(chatId), caption: truncate_(caption || "", 1000) };
  payload[config[1]] = String(fileId);
  return telegramRequest_(config[0], payload);
}

function cancelKeyboard_() {
  return {
    keyboard: [[{ text: "❌ لغو عملیات" }]],
    resize_keyboard: true,
    one_time_keyboard: true
  };
}

function skipCancelKeyboard_() {
  return {
    keyboard: [[{ text: "رد کردن" }, { text: "❌ لغو عملیات" }]],
    resize_keyboard: true,
    one_time_keyboard: true
  };
}

function getBotToken_() {
  return PropertiesService.getScriptProperties().getProperty("BOT_TOKEN") || "";
}

function telegramRequest_(method, payload) {
  const token = getBotToken_();
  if (!token) return { ok: false, description: "BOT_TOKEN is missing" };

  const url = "https://api.telegram.org/bot" + token + "/" + method;
  let response;
  try {
    response = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(payload || {}),
      muteHttpExceptions: true
    });
  } catch (error) {
    return { ok: false, description: String(error && error.message || error) };
  }

  const text = response.getContentText();
  try {
    return JSON.parse(text);
  } catch (error) {
    return { ok: false, description: text };
  }
}

function sendMessage_(chatId, text, replyMarkup, options) {
  const payload = {
    chat_id: String(chatId),
    text: truncate_(String(text || ""), 4096)
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  if (options) {
    Object.keys(options).forEach(function(k) { payload[k] = options[k]; });
  }
  let result = telegramRequest_("sendMessage", payload);
  if (!result.ok && payload.parse_mode) {
    // اگر قالب HTML خطا داد، بدون قالب بفرست
    delete payload.parse_mode;
    payload.text = payload.text.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    result = telegramRequest_("sendMessage", payload);
  }
  return result;
}

function sendPhoto_(chatId, photoFileId, caption, replyMarkup) {
  const payload = {
    chat_id: String(chatId),
    photo: String(photoFileId),
    caption: truncate_(caption || "", 1000)
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return telegramRequest_("sendPhoto", payload);
}

function sendDocument_(chatId, documentFileId, caption, replyMarkup) {
  const payload = {
    chat_id: String(chatId),
    document: String(documentFileId),
    caption: truncate_(caption || "", 1000)
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return telegramRequest_("sendDocument", payload);
}

// ارسال فایل ساخته‌شده (مثل اکسل گزارش) به‌صورت multipart
function sendDocumentBlob_(chatId, blob, caption) {
  const token = getBotToken_();
  if (!token) return { ok: false, description: "BOT_TOKEN is missing" };
  try {
    const response = UrlFetchApp.fetch("https://api.telegram.org/bot" + token + "/sendDocument", {
      method: "post",
      payload: {
        chat_id: String(chatId),
        caption: truncate_(caption || "", 1000),
        document: blob
      },
      muteHttpExceptions: true
    });
    return JSON.parse(response.getContentText());
  } catch (error) {
    return { ok: false, description: String(error && error.message || error) };
  }
}

// کپی پیام (بدون برچسب «فوروارد») — شناسه‌ی پیام جدید را برمی‌گرداند
function copyMessage_(toChatId, fromChatId, messageId, extra) {
  const payload = {
    chat_id: String(toChatId),
    from_chat_id: String(fromChatId),
    message_id: Number(messageId)
  };
  if (extra) Object.keys(extra).forEach(function(k) { payload[k] = extra[k]; });
  const r = telegramRequest_("copyMessage", payload);
  return r.ok && r.result ? String(r.result.message_id) : "";
}

function deleteMessage_(chatId, messageId) {
  const r = telegramRequest_("deleteMessage", { chat_id: String(chatId), message_id: Number(messageId) });
  return !!r.ok;
}

function answerCallbackQuery_(callbackQueryId) {
  return telegramRequest_("answerCallbackQuery", {
    callback_query_id: callbackQueryId
  });
}

function truncate_(value, maxLength) {
  const text = String(value || "");
  return text.length > maxLength ? text.slice(0, maxLength - 1) + "…" : text;
}

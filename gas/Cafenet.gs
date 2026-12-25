// ===== خدمات کافی‌نت دیجی‌تک: فهرست، ثبت سفارش، فاکتور، رسید، تأیید، تحویل نتیجه، پاک‌سازی مدارک =====

const SVC_ORDER_HEADERS_ = [
  "order_id", "user_id", "chat_id", "username", "service_id", "service_title", "category",
  "fields_json", "price", "quote", "discount", "discount_code", "amount", "status",
  "receipt_file_id", "receipt_type", "receipt_msg_id", "customer_name", "rating", "reminded",
  "created_at", "paid_at", "done_at", "updated_at"
];

const SVC_STATUS_ = {
  awaiting_quote: ["در انتظار تعیین قیمت", "💰"],
  awaiting_payment: ["منتظر پرداخت", "🧾"],
  awaiting_review: ["در حال بررسی رسید", "⏳"],
  approved: ["پرداخت تأیید شد، در حال انجام", "🛠"],
  done: ["انجام شد", "✅"],
  cancelled: ["لغو شده", "❌"]
};

function svcStatusLabel_(s) { return SVC_STATUS_[s] ? SVC_STATUS_[s][0] : s; }
function svcStatusEmoji_(s) { return SVC_STATUS_[s] ? SVC_STATUS_[s][1] : "•"; }

// ---------- فهرست خدمات و قیمت ----------

function svcMap_() {
  if (MEMO_.svcMap) return MEMO_.svcMap;
  const map = {};
  SERVICES.forEach(function(s) { map[s.id] = s; });
  MEMO_.svcMap = map;
  return map;
}

function svcById_(sid) { return svcMap_()[sid] || null; }

function categoryTitle_(cid) {
  for (let i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === cid) return CATEGORIES[i].title;
  return "سایر";
}

// مراحل سفارش هر خدمت؛ اگر خدمتی مرحله‌ی عکس نداشت، یک مرحله‌ی اختیاری عکس مدارک اضافه می‌شود
function svcFields_(svc) {
  const fields = (svc.fields || []).slice();
  const hasFile = fields.some(function(f) { return f[1] === "file"; });
  if (!hasFile) fields.push([DT.OPTIONAL_DOC_FIELD, "file"]);
  return fields;
}

function loadPriceOverrides_() {
  if (MEMO_.prices) return MEMO_.prices;
  const cache = CacheService.getScriptCache();
  const cached = cache.get("svc_prices_v1");
  if (cached) {
    try { MEMO_.prices = JSON.parse(cached); return MEMO_.prices; } catch (e) {}
  }
  const map = {};
  readTable_(APP.SHEETS.SVC_PRICES).forEach(function(r) {
    if (r.service_id !== "" && r.price !== "") map[String(r.service_id)] = Number(r.price) || 0;
  });
  MEMO_.prices = map;
  cache.put("svc_prices_v1", JSON.stringify(map), 600);
  return map;
}

// قیمت نهایی خدمت (عدد) یا null برای «توافقی»
function svcPrice_(svc) {
  const o = loadPriceOverrides_();
  if (Object.prototype.hasOwnProperty.call(o, svc.id)) return o[svc.id] > 0 ? o[svc.id] : null;
  return svc.price ? Number(svc.price) : null;
}

function priceText_(svc) {
  const p = svcPrice_(svc);
  return p ? formatMoney_(p) : "توافقی";
}

function showCategories_(chatId) {
  const rows = [];
  for (let i = 0; i < CATEGORIES.length; i += 2) {
    const row = [{ text: CATEGORIES[i].title, callback_data: "cat:" + CATEGORIES[i].id + ":0" }];
    if (CATEGORIES[i + 1]) row.push({ text: CATEGORIES[i + 1].title, callback_data: "cat:" + CATEGORIES[i + 1].id + ":0" });
    rows.push(row);
  }
  sendMessage_(chatId, "🗂 خدمات کافی‌نت " + (getSetting_("STORE_NAME") || DT.STORE_NAME) +
    "\nدسته‌ی موردنظر را انتخاب کنید (یا اسم کار را تایپ کنید):", { inline_keyboard: rows });
}

function showCategoryServices_(chatId, cid, page) {
  const list = SERVICES.filter(function(s) { return s.cat === cid; });
  if (!list.length) return sendMessage_(chatId, "در این دسته خدمتی نیست.");
  const size = DT.PAGE_SIZE;
  const pages = Math.ceil(list.length / size);
  const p = Math.max(0, Math.min(Number(page || 0), pages - 1));
  const rows = list.slice(p * size, p * size + size).map(function(s) {
    return [{ text: s.title + " — " + priceText_(s), callback_data: "svc:" + s.id }];
  });
  const nav = [];
  if (p > 0) nav.push({ text: "◀️ قبلی", callback_data: "cat:" + cid + ":" + (p - 1) });
  if (p < pages - 1) nav.push({ text: "بعدی ▶️", callback_data: "cat:" + cid + ":" + (p + 1) });
  if (nav.length) rows.push(nav);
  rows.push([{ text: "🔙 دسته‌ها", callback_data: "cats" }]);
  sendMessage_(chatId, categoryTitle_(cid) + "\nصفحه " + (p + 1) + " از " + pages + " — یکی را انتخاب کنید:",
    { inline_keyboard: rows });
}

function showServiceCard_(chatId, sid) {
  const s = svcById_(sid);
  if (!s) return sendMessage_(chatId, "این خدمت پیدا نشد.");
  const fields = svcFields_(s);
  const lines = [
    "🛎 " + s.title,
    "🗂 " + categoryTitle_(s.cat),
    "💰 هزینه: " + priceText_(s)
  ];
  if (s.eta) lines.push("⏱ زمان تقریبی: " + s.eta);
  if (s.note) lines.push("ℹ️ " + s.note);
  lines.push("", "📋 چیزهایی که از شما گرفته می‌شود:");
  fields.forEach(function(f, i) {
    lines.push((i + 1) + ". " + f[0] + (f[1] === "file" ? " 📎" : ""));
  });
  if (!svcPrice_(s)) lines.push("", "قیمت این خدمت بعد از بررسی درخواست شما اعلام می‌شود.");
  sendMessage_(chatId, lines.join("\n"), {
    inline_keyboard: [
      [{ text: "📝 ثبت سفارش", callback_data: "sord:" + s.id }],
      [{ text: "🔙 بازگشت", callback_data: "cat:" + s.cat + ":0" }]
    ]
  });
}

// ---------- ثبت سفارش و گرفتن اطلاعات ----------

function newSvcOrderId_() {
  const existing = {};
  const sheet = getSheet_(APP.SHEETS.SVC_ORDERS);
  if (sheet.getLastRow() >= 2) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().forEach(function(r) { existing[String(r[0])] = 1; });
  }
  for (let i = 0; i < 20; i++) {
    const id = "DT" + String(Math.floor(100000 + Math.random() * 900000));
    if (!existing[id]) return id;
  }
  return "DT" + String(Date.now()).slice(-6);
}

function startSvcOrder_(from, chatId, sid) {
  const s = svcById_(sid);
  if (!s) return sendMessage_(chatId, "این خدمت پیدا نشد.");
  const data = { orderId: newSvcOrderId_(), sid: sid, step: 0, fields: {}, chatId: String(chatId) };
  setSession_(from, "CUSTOMER_SVC_FIELD", data);
  sendMessage_(chatId,
    "📝 سفارش " + data.orderId + " — " + s.title + "\nهزینه: " + priceText_(s) +
    (s.eta ? "\n⏱ زمان تقریبی: " + s.eta : "") + "\n\nبرای لغو در هر مرحله «❌ لغو» را بزنید.",
    cancelKeyboard_());
  askSvcField_(chatId, data);
}

function askSvcField_(chatId, data) {
  const s = svcById_(data.sid);
  const fields = svcFields_(s);
  const f = fields[data.step];
  const optional = f[0].indexOf("اختیاری") !== -1;
  const prog = "(" + (data.step + 1) + " از " + fields.length + ") ";
  const buttons = [];
  if (optional) buttons.push([{ text: "⏭ رد کردن", callback_data: "fskip" }]);
  buttons.push([{ text: "❌ لغو", callback_data: "fcancel" }]);
  sendMessage_(chatId,
    prog + "لطفاً «" + f[0] + "» را بفرستید" +
    (f[1] === "file" ? "\n📎 عکس یا فایل؛ اگر چند صفحه است یکی‌یکی بفرستید و بعد «✅ ادامه» را بزنید." : ":"),
    { inline_keyboard: buttons });
}

function handleSvcFieldInput_(message, session) {
  const chatId = String(message.chat.id);
  const data = session.data;
  const s = svcById_(data.sid);
  if (!s) {
    clearSession_(String(message.from.id));
    return showCustomerMenu_(chatId, "این خدمت دیگر موجود نیست.");
  }
  const fields = svcFields_(s);
  const f = fields[data.step];
  if (!f) return finishSvcFields_(message.from, chatId, data);
  const label = f[0];
  const text = String(message.text || "").trim();
  const optional = label.indexOf("اختیاری") !== -1;

  if (optional && (text === "رد کردن" || text === "⏭ رد کردن")) {
    return advanceSvcField_(message.from, chatId, data, "—");
  }

  if (f[1] === "file") {
    const media = getAnyTelegramFile_(message);
    if (!media.fileId) {
      if (data.fields[label] && data.fields[label].files) {
        return sendMessage_(chatId, "برای ادامه دکمه‌ی «✅ ادامه» را بزنید، یا عکس دیگری بفرستید.",
          { inline_keyboard: [[{ text: "✅ ادامه", callback_data: "fnext" }]] });
      }
      return sendMessage_(chatId, "لطفاً عکس یا فایل بفرستید (📎 از دکمه‌ی سنجاق پایین صفحه).");
    }
    const cur = data.fields[label] && data.fields[label].files ? data.fields[label] : { files: [] };
    cur.files.push({ id: media.fileId, type: media.fileType, mid: String(message.message_id) });
    data.fields[label] = cur;
    setSession_(message.from, "CUSTOMER_SVC_FIELD", data);
    return sendMessage_(chatId,
      "✅ " + cur.files.length + " عکس/فایل برای «" + label + "» دریافت شد.\n" +
      "اگر صفحه یا مدرک دیگری دارید همین حالا بفرستید؛ وگرنه «✅ ادامه» را بزنید.",
      { inline_keyboard: [[{ text: "✅ ادامه", callback_data: "fnext" }], [{ text: "❌ لغو", callback_data: "fcancel" }]] });
  }

  if (!text) return sendMessage_(chatId, "لطفاً به‌صورت متن بفرستید.");
  return advanceSvcField_(message.from, chatId, data, normalizeDigits_(text).slice(0, 1000));
}

function advanceSvcField_(from, chatId, data, value) {
  const s = svcById_(data.sid);
  const fields = svcFields_(s);
  if (value !== undefined) data.fields[fields[data.step][0]] = value;
  data.step += 1;
  if (data.step < fields.length) {
    setSession_(from, "CUSTOMER_SVC_FIELD", data);
    return askSvcField_(chatId, data);
  }
  return finishSvcFields_(from, chatId, data);
}

function finishSvcFields_(from, chatId, data) {
  const s = svcById_(data.sid);
  const userId = String(from.id);
  const price = svcPrice_(s);
  const nameField = Object.keys(data.fields).filter(function(k) {
    return k.indexOf("نام") !== -1 && typeof data.fields[k] === "string" && data.fields[k] !== "—";
  })[0];
  const now = new Date();
  const order = {
    order_id: data.orderId,
    user_id: userId,
    chat_id: String(chatId),
    username: from.username || "",
    service_id: s.id,
    service_title: s.title,
    category: s.cat,
    fields_json: JSON.stringify(data.fields),
    price: price || "",
    quote: "",
    discount: 0,
    discount_code: "",
    amount: price || 0,
    status: price ? "awaiting_payment" : "awaiting_quote",
    customer_name: nameField ? String(data.fields[nameField]).slice(0, 60) : (from.first_name || ""),
    reminded: "",
    created_at: now,
    updated_at: now
  };
  appendObject_(APP.SHEETS.SVC_ORDERS, order);

  // شناسه‌ی پیام‌های مدارک در چت مشتری (برای پاک کردن بعد از اتمام کار)
  fileMids_(data.fields).forEach(function(mid) { trackDoc_(order.order_id, chatId, mid, "customer"); });

  if (price) {
    setSession_(from, "CUSTOMER_SVC_RECEIPT", { orderId: order.order_id });
    sendSvcInvoice_(order.order_id);
  } else {
    clearSession_(userId);
    showCustomerMenu_(chatId,
      "✅ درخواست " + order.order_id + " ثبت شد.\nکارشناس ما بررسی می‌کند و قیمت را همین‌جا برایتان می‌فرستد؛ بعد از آن پرداخت انجام می‌شود.");
    notifyAdminQuote_(order.order_id);
  }
}

function fileMids_(fields) {
  const out = [];
  Object.keys(fields || {}).forEach(function(k) {
    const v = fields[k];
    if (v && v.files) v.files.forEach(function(f) { if (f.mid) out.push(String(f.mid)); });
  });
  return out;
}

function fieldLines_(fields, word) {
  const keys = Object.keys(fields || {});
  if (!keys.length) return "";
  return keys.map(function(k) {
    const v = fields[k];
    if (v && v.files) return " • " + k + ": (" + v.files.length + " " + (word || "فایل") + ")";
    return " • " + k + ": " + v;
  }).join("\n");
}

// ---------- سفارش‌ها در شیت ----------

function getSvcOrder_(orderId) {
  orderId = String(orderId || "").toUpperCase();
  const sheet = getSheet_(APP.SHEETS.SVC_ORDERS);
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const ids = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === orderId) {
      const headers = tableHeaders_(APP.SHEETS.SVC_ORDERS);
      const row = sheet.getRange(i + 2, 1, 1, headers.length).getValues()[0];
      const o = { _row: i + 2 };
      headers.forEach(function(h, j) { o[h] = row[j]; });
      try { o.fields = JSON.parse(o.fields_json || "{}"); } catch (e) { o.fields = {}; }
      return o;
    }
  }
  return null;
}

function updateSvcOrder_(order, patch) {
  patch.updated_at = new Date();
  updateObject_(APP.SHEETS.SVC_ORDERS, order._row, patch);
  Object.keys(patch).forEach(function(k) { order[k] = patch[k]; });
}

function latestSvcOrderByStatus_(userId, statuses) {
  const list = readTable_(APP.SHEETS.SVC_ORDERS).filter(function(o) {
    return String(o.user_id) === String(userId) && statuses.indexOf(String(o.status)) !== -1;
  });
  return list.length ? list[list.length - 1] : null;
}

function svcStatusText_(orderId, userId) {
  const o = getSvcOrder_(orderId);
  if (!o || String(o.user_id) !== String(userId)) return "سفارشی با این کد برای شما پیدا نشد.";
  return "📦 سفارش " + o.order_id + "\nخدمت: " + o.service_title +
    "\nمبلغ: " + (Number(o.amount) ? formatMoney_(o.amount) : "—") +
    "\nوضعیت: " + svcStatusEmoji_(o.status) + " " + svcStatusLabel_(o.status);
}

function orderChat_(o) { return String(o.chat_id || o.user_id); }

// ---------- فاکتور ----------

function escapeHtml_(s) {
  return String(s === undefined || s === null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function svcBase_(o) {
  return Number(o.quote) || Number(o.price) || 0;
}

function sendSvcInvoice_(orderId) {
  const o = getSvcOrder_(orderId);
  if (!o) return;
  const s = svcById_(o.service_id) || { title: o.service_title };
  const base = svcBase_(o);
  const disc = Number(o.discount) || 0;
  const amount = Math.max(base - disc, 0);
  if (Number(o.amount) !== amount || o.status !== "awaiting_payment") {
    updateSvcOrder_(o, { amount: amount, status: amount ? "awaiting_payment" : "awaiting_review" });
  }
  const chat = orderChat_(o);
  const store = getSetting_("STORE_NAME") || DT.STORE_NAME;
  const card = getSetting_("CARD_NUMBER");
  const holder = getSetting_("CARD_HOLDER");
  const line = "━━━━━━━━━━━━━━━━";
  const fl = fieldLines_(o.fields, "فایل دریافت شد");

  const t = [];
  t.push("╔═══════════════════╗");
  t.push("        🧾 <b>فاکتور سفارش</b>");
  t.push("╚═══════════════════╝");
  t.push("🏪 " + escapeHtml_(store));
  t.push("🔖 شماره سفارش: <code>" + escapeHtml_(o.order_id) + "</code>");
  t.push("📅 تاریخ: " + jstr_(new Date()));
  t.push("🛎 خدمت: " + escapeHtml_(o.service_title));
  if (fl) {
    t.push(line);
    t.push("📋 <b>اطلاعات ثبت‌شده</b>");
    t.push(escapeHtml_(fl));
  }
  t.push(line);
  t.push("💰 هزینه‌ی خدمت: " + escapeHtml_(formatMoney_(base)));
  if (disc) t.push("🎁 تخفیف" + (o.discount_code ? " (" + escapeHtml_(o.discount_code) + ")" : "") + ": " + escapeHtml_(formatMoney_(disc)) + "-");
  t.push("✅ <b>مبلغ قابل پرداخت: " + escapeHtml_(formatMoney_(amount)) + "</b>");
  if (s.eta) t.push("⏱ زمان تقریبی انجام: " + escapeHtml_(s.eta));
  if (s.note) t.push("ℹ️ " + escapeHtml_(s.note));
  t.push(line);

  if (!amount) {
    t.push("مبلغ قابل پرداخت صفر است؛ سفارش برای بررسی ارسال شد ✅");
    sendMessage_(chat, t.join("\n"), null, { parse_mode: "HTML" });
    clearSession_(String(o.user_id));
    notifySvcReview_(o.order_id, null);
    return;
  }

  t.push("💳 شماره کارت: <code>" + escapeHtml_(card || "هنوز ثبت نشده") + "</code>");
  t.push("👤 به نام: " + escapeHtml_(holder || "—"));
  t.push(line);
  t.push("📸 <b>بعد از پرداخت، عکس رسید را بفرستید.</b>");
  t.push("سفارش فقط پس از تأیید پرداخت ثبت نهایی می‌شود.");
  const support = getSetting_("SUPPORT_TEXT");
  if (support) t.push("☎️ " + escapeHtml_(support));

  const buttons = [];
  if (getSetting_("DISCOUNT_CODES")) buttons.push([{ text: "🎁 کد تخفیف دارم", callback_data: "disc:" + o.order_id }]);
  buttons.push([{ text: "❌ لغو سفارش", callback_data: "ocancel:" + o.order_id }]);
  sendMessage_(chat, t.join("\n"), { inline_keyboard: buttons }, { parse_mode: "HTML" });
}

function discountCodes_() {
  const map = {};
  String(getSetting_("DISCOUNT_CODES") || "").split(/[,،\n]/).forEach(function(part) {
    const kv = part.split(":");
    if (kv.length === 2 && kv[0].trim()) map[kv[0].trim().toUpperCase()] = Number(normalizeDigits_(kv[1]).trim()) || 0;
  });
  return map;
}

function applyDiscount_(message, orderId, code) {
  const chatId = String(message.chat.id);
  const userId = String(message.from.id);
  const o = getSvcOrder_(orderId);
  if (!o || String(o.user_id) !== userId || o.status !== "awaiting_payment") {
    clearSession_(userId);
    return sendMessage_(chatId, "سفارش منتظر پرداختی پیدا نشد.");
  }
  setSession_(message.from, "CUSTOMER_SVC_RECEIPT", { orderId: orderId });
  const pct = discountCodes_()[normalizeDigits_(code).trim().toUpperCase()];
  if (!pct) {
    return sendMessage_(chatId, "❌ کد تخفیف معتبر نیست. می‌توانید دوباره امتحان کنید یا مبلغ فاکتور را پرداخت کنید.",
      { inline_keyboard: [[{ text: "🔁 دوباره", callback_data: "disc:" + orderId }, { text: "🧾 فاکتور", callback_data: "inv:" + orderId }]] });
  }
  if (o.discount_code) {
    return sendMessage_(chatId, "برای این سفارش قبلاً کد تخفیف اعمال شده.");
  }
  const disc = Math.floor(svcBase_(o) * Math.min(pct, 100) / 100);
  updateSvcOrder_(o, { discount: disc, discount_code: normalizeDigits_(code).trim().toUpperCase() });
  sendMessage_(chatId, "🎉 کد تخفیف " + pct + "٪ اعمال شد.");
  sendSvcInvoice_(orderId);
}

// ---------- رسید و بررسی مدیر ----------

function handleSvcReceipt_(message, orderId) {
  const chatId = String(message.chat.id);
  const userId = String(message.from.id);
  const o = getSvcOrder_(orderId);
  if (!o || String(o.user_id) !== userId) {
    clearSession_(userId);
    return showCustomerMenu_(chatId, "سفارش پیدا نشد.");
  }
  if (o.status !== "awaiting_payment") {
    clearSession_(userId);
    return sendMessage_(chatId, "سفارش " + orderId + " منتظر رسید نیست. وضعیت: " + svcStatusLabel_(o.status));
  }
  const photoId = getPhotoFileId_(message);
  const docId = getDocumentFileId_(message);
  if (!photoId && !docId) return sendMessage_(chatId, "رسید را به‌صورت عکس یا فایل بفرستید.");

  updateSvcOrder_(o, {
    status: "awaiting_review",
    receipt_file_id: photoId || docId,
    receipt_type: photoId ? "photo" : "document",
    receipt_msg_id: String(message.message_id),
    paid_at: new Date()
  });
  clearSession_(userId);
  const extra = inWorkHours_() ? "" : "\n🌙 الان خارج از ساعت کاری است؛ اول وقت (ساعت " + workStart_() + ") بررسی می‌شود.";
  showCustomerMenu_(chatId, "✅ رسید سفارش " + orderId + " دریافت شد و در حال بررسی است. نتیجه همین‌جا اطلاع داده می‌شود." + extra);
  notifySvcReview_(orderId, message);
}

function svcAdminText_(o, title) {
  const fl = fieldLines_(o.fields);
  return title + "\n" +
    "🔖 سفارش " + o.order_id + " — " + o.service_title + "\n" +
    "👤 مشتری: " + (o.customer_name || "—") + (o.username ? " (@" + o.username + ")" : "") + " — " + o.user_id + "\n" +
    (Number(o.amount) ? "💰 مبلغ: " + formatMoney_(o.amount) + (Number(o.discount) ? " (تخفیف " + formatMoney_(o.discount) + ")" : "") + "\n" : "") +
    "📍 وضعیت: " + svcStatusLabel_(o.status) +
    (fl ? "\n📋 اطلاعات:\n" + fl : "");
}

// فرستادن کپی مدارک مشتری برای مدیر (و ثبت برای پاک‌سازی)
function copyDocsToAdmin_(o, adminId) {
  let n = 0;
  const chat = orderChat_(o);
  Object.keys(o.fields || {}).forEach(function(k) {
    const v = o.fields[k];
    if (!v || !v.files) return;
    v.files.forEach(function(f, i) {
      let mid = "";
      if (f.mid) mid = copyMessage_(adminId, chat, f.mid, { caption: o.order_id + " — " + k + (v.files.length > 1 ? " (" + (i + 1) + ")" : "") });
      if (!mid && f.id) {
        const r = sendStoredMedia_(adminId, f.id, f.type, o.order_id + " — " + k);
        mid = r.ok && r.result ? String(r.result.message_id) : "";
      }
      if (mid) { trackDoc_(o.order_id, adminId, mid, "admin"); n++; }
    });
  });
  (o.fields._extra || []).forEach(function(f) {
    const mid = copyMessage_(adminId, chat, f.mid);
    if (mid) { trackDoc_(o.order_id, adminId, mid, "admin"); n++; }
  });
  return n;
}

function notifySvcReview_(orderId, receiptMessage) {
  const adminId = getSetting_("ADMIN_ID");
  const o = getSvcOrder_(orderId);
  if (!adminId || !o) return;
  sendMessage_(adminId, svcAdminText_(o, "🔔 رسید جدید"));
  copyDocsToAdmin_(o, adminId);
  if (receiptMessage) {
    copyMessage_(adminId, receiptMessage.chat.id, receiptMessage.message_id, { caption: "🧾 رسید سفارش " + orderId });
  } else if (o.receipt_file_id) {
    sendStoredMedia_(adminId, o.receipt_file_id, o.receipt_type, "🧾 رسید سفارش " + orderId);
  }
  sendMessage_(adminId,
    "رسید سفارش " + orderId + " را با مبلغ " + formatMoney_(o.amount) + " مقایسه کنید.\n(/ok " + orderId + "  یا  /no " + orderId + ")",
    { inline_keyboard: [[{ text: "✅ تأیید", callback_data: "sok:" + orderId }, { text: "❌ رد", callback_data: "sno:" + orderId }]] });
}

function notifyAdminQuote_(orderId) {
  const adminId = getSetting_("ADMIN_ID");
  const o = getSvcOrder_(orderId);
  if (!adminId || !o) return;
  sendMessage_(adminId, svcAdminText_(o, "💰 درخواست تعیین قیمت"));
  copyDocsToAdmin_(o, adminId);
  sendMessage_(adminId, "قیمت سفارش " + orderId + " را تعیین کنید (یا /price " + orderId + " مبلغ‌به‌تومان)",
    { inline_keyboard: [[{ text: "💰 تعیین قیمت", callback_data: "quote:" + orderId }]] });
}

function setSvcQuote_(chatId, from, orderId, amountText) {
  const o = getSvcOrder_(orderId);
  const amount = parseNumber_(amountText);
  if (!o || amount === null || amount <= 0) {
    return sendMessage_(chatId, "سفارش یا مبلغ نامعتبر است. فقط عدد به تومان بفرستید؛ مثال: 250000");
  }
  if (["awaiting_quote", "awaiting_payment"].indexOf(o.status) === -1) {
    if (from) clearSession_(String(from.id));
    return sendMessage_(chatId, "وضعیت این سفارش اجازه‌ی تعیین قیمت نمی‌دهد: " + svcStatusLabel_(o.status));
  }
  updateSvcOrder_(o, { quote: Math.round(amount), status: "awaiting_payment" });
  if (from) clearSession_(String(from.id));
  sendMessage_(chatId, "✅ قیمت " + formatMoney_(amount) + " برای سفارش " + orderId + " ثبت و فاکتور برای مشتری ارسال شد.");
  setSessionIfIdle_(o.user_id, "CUSTOMER_SVC_RECEIPT", { orderId: orderId });
  sendMessage_(orderChat_(o), "💰 قیمت سفارش " + orderId + " اعلام شد.");
  sendSvcInvoice_(orderId);
}

function svcAction_(chatId, act, orderId) {
  const o = getSvcOrder_(orderId);
  if (!o) return sendMessage_(chatId, "سفارش " + orderId + " پیدا نشد.");
  const store = getSetting_("STORE_NAME") || DT.STORE_NAME;
  const customer = orderChat_(o);
  const s = svcById_(o.service_id) || {};

  if (act === "ok") {
    if (o.status !== "awaiting_review") return sendMessage_(chatId, "این سفارش منتظر بررسی رسید نیست (" + svcStatusLabel_(o.status) + ").");
    updateSvcOrder_(o, { status: "approved" });
    const support = getSetting_("SUPPORT_TEXT");
    sendMessage_(customer,
      "╔══════════════╗\n   ✅ پرداخت تأیید شد\n╚══════════════╝\n" +
      "🔖 سفارش " + orderId + " — " + o.service_title + "\n" +
      "💰 مبلغ پرداختی: " + formatMoney_(o.amount) + "\n" +
      "سفارش شما ثبت نهایی شد و کارشناس ما مشغول انجام آن است." +
      (s.eta ? "\n⏱ زمان تقریبی: " + s.eta : "") + (support ? "\n☎️ " + support : "") + "\n" + store);
    return sendMessage_(chatId, "✅ سفارش " + orderId + " تأیید شد. حالا کار را انجام بده:", svcWorkButtons_(orderId));
  }

  if (act === "no") {
    if (o.status !== "awaiting_review") return sendMessage_(chatId, "این سفارش منتظر بررسی رسید نیست.");
    updateSvcOrder_(o, { status: "awaiting_payment" });
    setSessionIfIdle_(o.user_id, "CUSTOMER_SVC_RECEIPT", { orderId: orderId });
    sendMessage_(customer, "⛔ رسید سفارش " + orderId + " تأیید نشد. لطفاً رسید صحیح با مبلغ " + formatMoney_(o.amount) +
      " را بفرستید یا با «💬 پشتیبانی» در ارتباط باشید.");
    return sendMessage_(chatId, "رسید " + orderId + " رد شد و به مشتری اطلاع داده شد.");
  }

  if (act === "code") {
    if (o.status !== "approved") return sendMessage_(chatId, "درخواست کد فقط بعد از تأیید پرداخت ممکن است.");
    setOtpWait_(o.user_id, orderId);
    sendMessage_(customer, "🔑 برای ادامه‌ی سفارش " + orderId + "، یک کد تأیید به گوشی شما پیامک شده.\n" +
      "لطفاً همان کد را همین‌جا بفرستید.\n⚠️ رمز کارت بانکی را هرگز نفرستید.");
    return sendMessage_(chatId, "از مشتری سفارش " + orderId + " کد خواسته شد؛ به محض ارسال برایت می‌آید.");
  }

  if (act === "send") {
    if (["approved", "done"].indexOf(o.status) === -1) return sendMessage_(chatId, "ارسال نتیجه بعد از تأیید پرداخت ممکن است.");
    setSessionById_(chatId, "ADMIN_SEND_RESULT", { orderId: orderId });
    return sendMessage_(chatId, "📤 فایل، عکس یا متن نتیجه‌ی سفارش " + orderId + " را بفرست تا برای مشتری برود.", cancelKeyboard_());
  }

  if (act === "done") {
    if (o.status !== "approved") return sendMessage_(chatId, "«کار انجام شد» فقط برای سفارش تأییدشده ممکن است (" + svcStatusLabel_(o.status) + ").");
    updateSvcOrder_(o, { status: "done", done_at: new Date() });
    clearOtpWait_(o.user_id);
    sendMessage_(customer, "✅ سفارش " + orderId + " انجام شد. از اعتماد شما به " + store + " سپاسگزاریم 🌹\nبه کار ما چه امتیازی می‌دهید؟", {
      inline_keyboard: [
        [{ text: "⭐⭐⭐⭐⭐", callback_data: "rate:" + orderId + ":5" }],
        [{ text: "⭐⭐⭐⭐", callback_data: "rate:" + orderId + ":4" }, { text: "⭐⭐⭐", callback_data: "rate:" + orderId + ":3" }],
        [{ text: "⭐⭐", callback_data: "rate:" + orderId + ":2" }, { text: "⭐", callback_data: "rate:" + orderId + ":1" }]
      ]
    });
    let msg = "🏁 سفارش " + orderId + " بسته شد.";
    if (deleteDocsOnDone_()) {
      const n = wipeSvcDocs_(orderId, true);
      msg += "\n🔒 مدارک مشتری حذف شد (" + n + " پیام).";
    }
    return sendMessage_(chatId, msg, { inline_keyboard: [[{ text: "📤 ارسال نتیجه به مشتری", callback_data: "ssend:" + orderId }]] });
  }

  if (act === "wipe") {
    const n = wipeSvcDocs_(orderId, true);
    return sendMessage_(chatId, "🔒 مدارک و اطلاعات شخصی سفارش " + orderId + " حذف شد (" + n + " پیام).");
  }

  if (act === "docs") {
    const n = copyDocsToAdmin_(o, chatId);
    return sendMessage_(chatId, n ? "📎 " + n + " مدرک سفارش " + orderId + " بالا ارسال شد." : "مدرکی برای این سفارش نمانده.");
  }

  if (act === "quote") {
    if (["awaiting_quote", "awaiting_payment"].indexOf(o.status) === -1) return sendMessage_(chatId, "تعیین قیمت برای این وضعیت ممکن نیست.");
    setSessionById_(chatId, "ADMIN_QUOTE", { orderId: orderId });
    return sendMessage_(chatId, "مبلغ سفارش " + orderId + " (" + o.service_title + ") را به تومان بفرست (فقط عدد):", cancelKeyboard_());
  }

  if (act === "view") return showSvcOrderAdmin_(chatId, orderId);

  sendMessage_(chatId, "این عملیات برای وضعیت فعلی سفارش ممکن نیست.");
}

function svcWorkButtons_(orderId) {
  return {
    inline_keyboard: [
      [{ text: "🔑 درخواست کد", callback_data: "scode:" + orderId }, { text: "📤 ارسال نتیجه", callback_data: "ssend:" + orderId }],
      [{ text: "✅ کار انجام شد", callback_data: "sdone:" + orderId }]
    ]
  };
}

function showSvcOrderAdmin_(chatId, orderId) {
  const o = getSvcOrder_(orderId);
  if (!o) return sendMessage_(chatId, "سفارش پیدا نشد.");
  const b = [];
  if (o.status === "awaiting_quote") b.push([{ text: "💰 تعیین قیمت", callback_data: "quote:" + orderId }]);
  if (o.status === "awaiting_review") b.push([{ text: "✅ تأیید", callback_data: "sok:" + orderId }, { text: "❌ رد", callback_data: "sno:" + orderId }]);
  if (o.status === "approved") svcWorkButtons_(orderId).inline_keyboard.forEach(function(r) { b.push(r); });
  if (o.status === "done") b.push([{ text: "📤 ارسال نتیجه", callback_data: "ssend:" + orderId }]);
  b.push([{ text: "📎 دیدن مدارک", callback_data: "sdocs:" + orderId }, { text: "💬 پیام به مشتری", callback_data: "reply:" + o.user_id }]);
  b.push([{ text: "🔒 پاک کردن مدارک", callback_data: "swipe:" + orderId }]);
  const dates = "\n🕒 ثبت: " + (o.created_at ? jstr_(o.created_at) : "—") + (o.paid_at ? "\n💳 رسید: " + jstr_(o.paid_at) : "") +
    (o.done_at ? "\n🏁 انجام: " + jstr_(o.done_at) : "") + (o.rating ? "\n⭐ امتیاز: " + o.rating : "");
  sendMessage_(chatId, svcAdminText_(o, svcStatusEmoji_(o.status) + " جزئیات سفارش") + dates, { inline_keyboard: b });
}

function showSvcQueue_(chatId) {
  const all = readTable_(APP.SHEETS.SVC_ORDERS);
  const open = all.filter(function(o) {
    return ["awaiting_quote", "awaiting_review", "approved"].indexOf(String(o.status)) !== -1;
  });
  const waitingPay = all.filter(function(o) { return o.status === "awaiting_payment"; }).length;
  const rows = open.slice(-30).reverse().map(function(o) {
    return [{ text: svcStatusEmoji_(o.status) + " " + o.order_id + " | " + truncate_(o.service_title, 30), callback_data: "so:" + o.order_id }];
  });
  const recent = all.filter(function(o) { return o.status === "done"; }).slice(-5).reverse().map(function(o) {
    return [{ text: "✅ " + o.order_id + " | " + truncate_(o.service_title, 30), callback_data: "so:" + o.order_id }];
  });
  const count = function(st) { return open.filter(function(o) { return o.status === st; }).length; };
  const text = "🗂 صف کارهای کافی‌نت\n\n" +
    "💰 منتظر تعیین قیمت: " + count("awaiting_quote") + "\n" +
    "⏳ رسید برای بررسی: " + count("awaiting_review") + "\n" +
    "🛠 در حال انجام: " + count("approved") + "\n" +
    "🧾 منتظر پرداخت مشتری: " + waitingPay +
    (rows.length ? "\n\nروی سفارش بزن:" : "\n\nصف خالی است ✅") +
    (recent.length ? "\n(پایین: آخرین سفارش‌های انجام‌شده)" : "");
  sendMessage_(chatId, text, (rows.length || recent.length) ? { inline_keyboard: rows.concat(recent) } : null);
}

// ---------- تحویل نتیجه ----------

function sendSvcResult_(message, orderId) {
  const chatId = String(message.chat.id);
  const o = getSvcOrder_(orderId);
  clearSession_(String(message.from.id));
  if (!o) return sendMessage_(chatId, "سفارش پیدا نشد.");
  const mid = copyMessage_(orderChat_(o), chatId, message.message_id);
  if (!mid && message.text) sendMessage_(orderChat_(o), message.text);
  sendMessage_(orderChat_(o), "📎 نتیجه سفارش " + orderId + " از طرف " + (getSetting_("STORE_NAME") || DT.STORE_NAME) + " برای شما ارسال شد.");
  const b = o.status === "approved"
    ? { inline_keyboard: [[{ text: "📤 ارسال فایل دیگر", callback_data: "ssend:" + orderId }], [{ text: "✅ کار انجام شد", callback_data: "sdone:" + orderId }]] }
    : { inline_keyboard: [[{ text: "📤 ارسال فایل دیگر", callback_data: "ssend:" + orderId }]] };
  sendMessage_(chatId, "✅ برای مشتری سفارش " + orderId + " ارسال شد.", b);
  showAdminMenu_(chatId, "");
}

// ---------- پاک‌سازی مدارک ----------

function trackDoc_(orderId, chatId, messageId, kind) {
  if (!messageId) return;
  getSheet_(APP.SHEETS.ORDER_DOCS).appendRow([orderId, String(chatId), String(messageId), kind || "", new Date()]);
}

function wipeSvcDocs_(orderId, notify) {
  const o = getSvcOrder_(orderId);
  if (!o) return 0;
  const sheet = getSheet_(APP.SHEETS.ORDER_DOCS);
  const last = sheet.getLastRow();
  let n = 0;
  const seen = {};
  if (last >= 2) {
    const values = sheet.getRange(2, 1, last - 1, 5).getValues();
    const keep = [];
    values.forEach(function(r) {
      if (String(r[0]) === String(orderId)) {
        const key = r[1] + ":" + r[2];
        if (!seen[key]) {
          seen[key] = 1;
          if (deleteMessage_(r[1], r[2])) n++;
        }
      } else {
        keep.push(r);
      }
    });
    if (keep.length !== values.length) {
      sheet.getRange(2, 1, values.length, 5).clearContent();
      if (keep.length) sheet.getRange(2, 1, keep.length, 5).setValues(keep);
    }
  }
  // مدارکی که ثبت نشده بودند ولی در اطلاعات سفارش هستند
  fileMids_(o.fields).forEach(function(mid) {
    const key = orderChat_(o) + ":" + mid;
    if (!seen[key]) { seen[key] = 1; if (deleteMessage_(orderChat_(o), mid)) n++; }
  });
  const hadDocs = Object.keys(seen).length > 0;
  updateSvcOrder_(o, { fields_json: "{}" });
  if (notify && hadDocs) {
    sendMessage_(orderChat_(o), "🔒 برای حفظ حریم خصوصی شما، عکس مدارک و اطلاعات شخصی سفارش " + orderId + " از ربات و سیستم ما حذف شد.");
  }
  return n;
}

// ---------- کد پیامکی (OTP) ----------

function setOtpWait_(userId, orderId) {
  PropertiesService.getScriptProperties().setProperty("OTP_" + userId, String(orderId));
  CacheService.getScriptCache().put("otp_" + userId, String(orderId), 21600);
}

function getOtpWait_(userId) {
  const c = CacheService.getScriptCache().get("otp_" + userId);
  if (c === "-") return "";
  if (c) return c;
  const p = PropertiesService.getScriptProperties().getProperty("OTP_" + userId) || "";
  CacheService.getScriptCache().put("otp_" + userId, p || "-", 21600);
  return p;
}

function clearOtpWait_(userId) {
  PropertiesService.getScriptProperties().deleteProperty("OTP_" + userId);
  CacheService.getScriptCache().put("otp_" + userId, "-", 21600);
}

function relayOtp_(message, orderId) {
  const chatId = String(message.chat.id);
  const userId = String(message.from.id);
  clearOtpWait_(userId);
  const adminId = getSetting_("ADMIN_ID");
  trackDoc_(orderId, chatId, message.message_id, "otp");
  if (adminId) {
    const r = sendMessage_(adminId, "🔑 کد ارسالی مشتری برای سفارش " + orderId + ":\n<code>" + escapeHtml_(message.text) + "</code>",
      svcWorkButtons_(orderId), { parse_mode: "HTML" });
    if (r.ok && r.result) trackDoc_(orderId, adminId, r.result.message_id, "otp");
  }
  sendMessage_(chatId, "کد دریافت شد ✅ کار شما در حال انجام است.");
}

// ---------- مدارک اضافه بعد از ثبت سفارش ----------

function showDocsOrderPicker_(chatId, userId) {
  const list = readTable_(APP.SHEETS.SVC_ORDERS).filter(function(o) {
    return String(o.user_id) === String(userId) &&
      ["awaiting_payment", "awaiting_review", "approved", "awaiting_quote"].indexOf(String(o.status)) !== -1;
  }).slice(-6).reverse();
  if (!list.length) {
    return sendMessage_(chatId, "سفارش فعالی ندارید. اول از «🗂 خدمات کافی‌نت» خدمت را انتخاب کنید؛ در مراحل سفارش، مدارک خواسته می‌شود.");
  }
  sendMessage_(chatId, "📎 مدارک را برای کدام سفارش می‌فرستید؟", {
    inline_keyboard: list.map(function(o) {
      return [{ text: o.order_id + " — " + truncate_(o.service_title, 35), callback_data: "docs:" + o.order_id }];
    })
  });
}

function handleExtraDoc_(message, orderId) {
  const chatId = String(message.chat.id);
  const media = getAnyTelegramFile_(message);
  if (!media.fileId) {
    return sendMessage_(chatId, "عکس یا فایل مدرک را بفرستید، یا «✅ تمام» را بزنید.",
      { inline_keyboard: [[{ text: "✅ تمام", callback_data: "docsend" }]] });
  }
  const o = getSvcOrder_(orderId);
  if (!o || String(o.user_id) !== String(message.from.id)) {
    clearSession_(String(message.from.id));
    return sendMessage_(chatId, "سفارش پیدا نشد.");
  }
  const fields = o.fields || {};
  fields._extra = fields._extra || [];
  fields._extra.push({ mid: String(message.message_id), id: media.fileId, type: media.fileType });
  updateSvcOrder_(o, { fields_json: JSON.stringify(fields) });
  trackDoc_(orderId, chatId, message.message_id, "customer");
  const adminId = getSetting_("ADMIN_ID");
  if (adminId) {
    const caption = message.caption ? "\nتوضیح: " + message.caption : "";
    const mid = copyMessage_(adminId, chatId, message.message_id, { caption: "📎 مدرک جدید سفارش " + orderId + " — " + o.service_title + caption });
    if (mid) trackDoc_(orderId, adminId, mid, "admin");
  }
  sendMessage_(chatId, "📥 دریافت شد (" + fields._extra.length + "). مدرک بعدی را بفرستید یا «✅ تمام» را بزنید.",
    { inline_keyboard: [[{ text: "✅ تمام", callback_data: "docsend" }]] });
}

// ---------- دکمه‌ها ----------

function handleCustomerCallback_(query, data, chatId, userId) {
  const from = query.from;

  if (data === "home") { clearSession_(userId); showCustomerMenu_(chatId); return true; }
  if (data === "cats") { showCategories_(chatId); return true; }
  if (data.indexOf("cat:") === 0) {
    const p = data.split(":");
    showCategoryServices_(chatId, p[1], Number(p[2] || 0));
    return true;
  }
  if (data.indexOf("svc:") === 0) { showServiceCard_(chatId, data.slice(4)); return true; }
  if (data.indexOf("sord:") === 0) { startSvcOrder_(from, chatId, data.slice(5)); return true; }

  if (data === "fnext" || data === "fskip" || data === "fcancel") {
    const session = getSession_(userId);
    if (!session || session.state !== "CUSTOMER_SVC_FIELD") {
      sendMessage_(chatId, "این مرحله تمام شده. از منو دوباره شروع کنید.");
      return true;
    }
    if (data === "fcancel") {
      clearSession_(userId);
      showCustomerMenu_(chatId, "سفارش لغو شد.");
      return true;
    }
    const d = session.data;
    const fields = svcFields_(svcById_(d.sid));
    const f = fields[d.step];
    if (!f) { finishSvcFields_(from, chatId, d); return true; }
    if (data === "fskip") {
      if (f[0].indexOf("اختیاری") === -1) { sendMessage_(chatId, "این مورد اجباری است."); return true; }
      advanceSvcField_(from, chatId, d, "—");
      return true;
    }
    // fnext: فقط وقتی برای فیلد فایل حداقل یک فایل آمده باشد
    if (f[1] === "file" && !(d.fields[f[0]] && d.fields[f[0]].files && d.fields[f[0]].files.length)) {
      sendMessage_(chatId, f[0].indexOf("اختیاری") !== -1 ? "عکسی نفرستادید؛ برای رد شدن «⏭ رد کردن» را بزنید." : "اول عکس یا فایل را بفرستید.",
        f[0].indexOf("اختیاری") !== -1 ? { inline_keyboard: [[{ text: "⏭ رد کردن", callback_data: "fskip" }]] } : null);
      return true;
    }
    advanceSvcField_(from, chatId, d);
    return true;
  }

  if (data.indexOf("inv:") === 0) {
    const o = getSvcOrder_(data.slice(4));
    if (o && String(o.user_id) === userId && o.status === "awaiting_payment") {
      setSession_(from, "CUSTOMER_SVC_RECEIPT", { orderId: o.order_id });
      sendSvcInvoice_(o.order_id);
    } else {
      sendMessage_(chatId, "این سفارش منتظر پرداخت نیست.");
    }
    return true;
  }

  if (data.indexOf("disc:") === 0) {
    setSession_(from, "CUSTOMER_DISCOUNT", { orderId: data.slice(5) });
    sendMessage_(chatId, "🎁 کد تخفیف را بفرستید:", cancelKeyboard_());
    return true;
  }

  if (data.indexOf("ocancel:") === 0) {
    const o = getSvcOrder_(data.slice(8));
    if (o && String(o.user_id) === userId && ["awaiting_payment", "awaiting_quote"].indexOf(String(o.status)) !== -1) {
      updateSvcOrder_(o, { status: "cancelled" });
      clearSession_(userId);
      showCustomerMenu_(chatId, "سفارش " + o.order_id + " لغو شد.");
      const adminId = getSetting_("ADMIN_ID");
      if (adminId) sendMessage_(adminId, "❌ مشتری سفارش " + o.order_id + " (" + o.service_title + ") را لغو کرد.");
    } else {
      sendMessage_(chatId, "این سفارش قابل لغو نیست؛ اگر رسید فرستاده‌اید با پشتیبانی در ارتباط باشید.");
    }
    return true;
  }

  if (data.indexOf("docs:") === 0) {
    const o = getSvcOrder_(data.slice(5));
    if (!o || String(o.user_id) !== userId) return true;
    setSession_(from, "CUSTOMER_EXTRA_DOCS", { orderId: o.order_id });
    sendMessage_(chatId, "📎 عکس یا فایل مدارک سفارش " + o.order_id + " را بفرستید (چند تا پشت سر هم هم می‌شود). در پایان «✅ تمام» را بزنید.",
      { inline_keyboard: [[{ text: "✅ تمام", callback_data: "docsend" }]] });
    return true;
  }

  if (data === "docsend") {
    const session = getSession_(userId);
    const oid = session && session.state === "CUSTOMER_EXTRA_DOCS" ? session.data.orderId : "";
    clearSession_(userId);
    showCustomerMenu_(chatId, oid ? "✅ مدارک سفارش " + oid + " به کارشناس رسید." : "باشه.");
    return true;
  }

  if (data.indexOf("rate:") === 0) {
    const p = data.split(":");
    const o = getSvcOrder_(p[1]);
    const n = Math.max(1, Math.min(5, Number(p[2]) || 5));
    if (o && String(o.user_id) === userId) {
      if (o.rating) { sendMessage_(chatId, "امتیاز شما قبلاً ثبت شده. سپاس 🌹"); return true; }
      updateSvcOrder_(o, { rating: n });
      sendMessage_(chatId, "سپاس از امتیاز شما 🌹" + (n >= 4 ? "" : "\nحتماً بررسی می‌کنیم تا بهتر شویم."));
      const adminId = getSetting_("ADMIN_ID");
      if (adminId) sendMessage_(adminId, new Array(n + 1).join("⭐") + " امتیاز سفارش " + o.order_id);
    }
    return true;
  }

  return false;
}

function handleAdminCallback_(query, data, chatId) {
  const map = { "sok:": "ok", "sno:": "no", "scode:": "code", "ssend:": "send", "sdone:": "done",
                "swipe:": "wipe", "sdocs:": "docs", "quote:": "quote", "so:": "view" };
  const keys = Object.keys(map);
  for (let i = 0; i < keys.length; i++) {
    if (data.indexOf(keys[i]) === 0) {
      svcAction_(chatId, map[keys[i]], data.slice(keys[i].length));
      return true;
    }
  }
  if (data === "squeue") { showSvcQueue_(chatId); return true; }
  if (data === "pcats") { showPriceCategories_(chatId); return true; }
  if (data.indexOf("pcat:") === 0) {
    const p = data.split(":");
    showPriceServices_(chatId, p[1], Number(p[2] || 0));
    return true;
  }
  if (data.indexOf("pedit:") === 0) { startSvcPriceEdit_(query.from, chatId, data.slice(6)); return true; }
  if (data.indexOf("pdef:") === 0) { resetSvcPrice_(chatId, query.from, data.slice(5)); return true; }
  if (data.indexOf("rep:") === 0) { sendReport_(chatId, data.slice(4)); return true; }
  if (data.indexOf("xls:") === 0) { sendReportExcel_(chatId, data.slice(4)); return true; }
  if (data === "bcgo") { runBroadcastFromSession_(query.from, chatId); return true; }
  if (data === "bcno") { clearSession_(String(query.from.id)); showAdminMenu_(chatId, "پیام همگانی لغو شد."); return true; }
  return false;
}

// دستورهای متنی مدیر
function handleAdminCommand_(message, text) {
  const chatId = String(message.chat.id);
  const parts = normalizeDigits_(text).split(/\s+/);
  const cmd = parts[0].toLowerCase().replace(/@.*$/, "");
  const arg = (parts[1] || "").toUpperCase();
  const actions = { "/ok": "ok", "/no": "no", "/done": "done", "/code": "code", "/wipe": "wipe", "/send": "send" };

  if (actions[cmd]) {
    if (!arg) { sendMessage_(chatId, "فرمت: " + cmd + " DT123456"); return true; }
    svcAction_(chatId, actions[cmd], arg);
    return true;
  }
  if (cmd === "/price") {
    if (parts.length < 3) { sendMessage_(chatId, "فرمت: /price DT123456 250000"); return true; }
    setSvcQuote_(chatId, null, arg, parts[2]);
    return true;
  }
  if (cmd === "/setprice") {
    const sid = parts[1] || "";
    if (!svcById_(sid) || parts.length < 3 || parseNumber_(parts[2]) === null) {
      sendMessage_(chatId, "فرمت: /setprice شناسه_خدمت مبلغ (۰ یعنی توافقی)\nمثال: /setprice sana 120000");
      return true;
    }
    saveSvcPrice_(sid, parseNumber_(parts[2]));
    sendMessage_(chatId, "✅ " + svcById_(sid).title + ": " + priceText_(svcById_(sid)));
    return true;
  }
  if (cmd === "/report") { sendReport_(chatId, (parts[1] || "day").toLowerCase()); return true; }
  if (cmd === "/stats") { showStats_(chatId); return true; }
  if (cmd === "/panel" || cmd === "/admin") { showAdminMenu_(chatId, "🛠 پنل مدیریت"); return true; }
  if (cmd === "/pending" || cmd === "/queue") { showSvcQueue_(chatId); return true; }
  if (cmd === "/broadcast") {
    const body = text.replace(/^\/broadcast(@\S+)?\s*/i, "");
    if (!body) { sendMessage_(chatId, "فرمت: /broadcast متن پیام"); return true; }
    startBroadcast_(chatId, { text: body });
    return true;
  }
  if (cmd === "/reply") {
    if (parts.length < 3) { sendMessage_(chatId, "فرمت: /reply آیدی_کاربر متن"); return true; }
    const body = text.split(/\s+/).slice(2).join(" ");
    sendMessage_(parts[1], "💬 پاسخ پشتیبانی " + (getSetting_("STORE_NAME") || DT.STORE_NAME) + ":\n" + body);
    sendMessage_(chatId, "پاسخ ارسال شد.");
    return true;
  }
  if (cmd === "/setai") { setAiConfig_(chatId, text.split(/\s+/).slice(1)); return true; }
  return false;
}

// ---------- کمکی‌ها ----------

// اگر مشتری وسط کار دیگری نیست، منتظر رسید بماند (در غیر این صورت عکس بعدی‌اش در منوی اصلی رسید حساب می‌شود)
function setSessionIfIdle_(userId, state, data) {
  const cur = getSession_(userId);
  if (!cur || cur.state === "CUSTOMER_SVC_RECEIPT") setSessionById_(userId, state, data);
}

function registerUser_(from, chatId) {
  const id = String(from.id);
  const cache = CacheService.getScriptCache();
  if (cache.get("u_" + id)) return;
  const sheet = getSheet_(APP.SHEETS.USERS);
  let exists = false;
  if (sheet.getLastRow() >= 2) {
    const ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) { exists = true; break; }
  }
  if (!exists) sheet.appendRow([id, String(chatId), from.username || "", from.first_name || "", new Date()]);
  cache.put("u_" + id, "1", 21600);
}

function workStart_() { const v = Number(getSetting_("WORK_START")); return isNaN(v) || getSetting_("WORK_START") === "" ? DT.WORK_START : v; }
function workEnd_() { const v = Number(getSetting_("WORK_END")); return isNaN(v) || getSetting_("WORK_END") === "" ? DT.WORK_END : v; }

function inWorkHours_() {
  const h = Number(Utilities.formatDate(new Date(), DT.TZ, "H"));
  return h >= workStart_() && h < workEnd_();
}

function workHoursNotice_() {
  return inWorkHours_() ? "" :
    "\n\n🌙 الان خارج از ساعت کاری هستیم (" + workStart_() + " تا " + workEnd_() + ")؛ سفارش ثبت می‌شود و اول وقت انجام می‌شود.";
}

function deleteDocsOnDone_() {
  const v = getSetting_("DELETE_DOCS_ON_DONE");
  return v === "" ? DT.DELETE_DOCS_ON_DONE === "true" : String(v).toLowerCase() === "true";
}

function showFaq_(chatId) {
  const support = getSetting_("SUPPORT_TEXT");
  sendMessage_(chatId, "❓ سؤالات متداول\n\n" + DT.FAQ.map(function(q) {
    return "🔹 " + q[0] + "\n" + q[1];
  }).join("\n\n") + "\n\n🕒 ساعت کاری: " + workStart_() + " تا " + workEnd_() + (support ? "\n☎️ " + support : ""));
}

// جستجوی ساده (مثل نسخه‌ی پایتون): تعداد کلمات مشترک با عنوان، کلیدواژه و دسته
function searchServices_(chatId, text) {
  const words = normFa_(text).split(" ").filter(function(w) { return w.length > 1; });
  if (!words.length) return false;
  const scored = [];
  SERVICES.forEach(function(s) {
    const hay = normFa_(s.title + " " + (s.keywords || []).join(" ") + " " + categoryTitle_(s.cat));
    let sc = 0;
    words.forEach(function(w) { if (hay.indexOf(w) !== -1) sc++; });
    if (sc) scored.push([sc, s]);
  });
  if (!scored.length) return false;
  scored.sort(function(a, b) { return b[0] - a[0]; });
  const rows = scored.slice(0, 8).map(function(x) {
    return [{ text: x[1].title + " — " + priceText_(x[1]), callback_data: "svc:" + x[1].id }];
  });
  rows.push([{ text: "🗂 همه‌ی دسته‌ها", callback_data: "cats" }]);
  sendMessage_(chatId, "🔎 این خدمات پیدا شد:", { inline_keyboard: rows });
  return true;
}

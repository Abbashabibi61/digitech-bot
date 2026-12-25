// ===== پنل مدیر دیجی‌تک: قیمت خدمات، گزارش فروش و اکسل، آمار، پیام همگانی، کارهای خودکار =====

// ---------- قیمت خدمات ----------

function showPriceCategories_(chatId) {
  const n = Object.keys(loadPriceOverrides_()).length;
  const rows = CATEGORIES.map(function(c) { return [{ text: "✏️ " + c.title, callback_data: "pcat:" + c.id + ":0" }]; });
  sendMessage_(chatId, "💰 قیمت خدمات کافی‌نت\nدسته را انتخاب کن، بعد روی خدمت بزن و قیمت جدید را بفرست.\n" +
    "(" + n + " قیمت دستی تغییر کرده) — یا مستقیم: /setprice شناسه مبلغ", { inline_keyboard: rows });
}

function showPriceServices_(chatId, cid, page) {
  const list = SERVICES.filter(function(s) { return s.cat === cid; });
  const size = 10;
  const pages = Math.max(1, Math.ceil(list.length / size));
  const p = Math.max(0, Math.min(Number(page || 0), pages - 1));
  const rows = list.slice(p * size, p * size + size).map(function(s) {
    return [{ text: "✏️ " + s.title + " — " + priceText_(s), callback_data: "pedit:" + s.id }];
  });
  const nav = [];
  if (p > 0) nav.push({ text: "◀️ قبلی", callback_data: "pcat:" + cid + ":" + (p - 1) });
  if (p < pages - 1) nav.push({ text: "بعدی ▶️", callback_data: "pcat:" + cid + ":" + (p + 1) });
  if (nav.length) rows.push(nav);
  rows.push([{ text: "🔙 دسته‌ها", callback_data: "pcats" }]);
  sendMessage_(chatId, categoryTitle_(cid) + " — صفحه " + (p + 1) + " از " + pages + "\nروی خدمتی که قیمتش را می‌خواهی عوض کنی بزن:",
    { inline_keyboard: rows });
}

function startSvcPriceEdit_(from, chatId, sid) {
  const s = svcById_(sid);
  if (!s) return sendMessage_(chatId, "خدمت پیدا نشد.");
  setSession_(from, "ADMIN_SVC_PRICE", { serviceId: sid });
  sendMessage_(chatId,
    "✏️ " + s.title + "\nشناسه: " + s.id + "\nقیمت فعلی: " + priceText_(s) +
    "\nقیمت تعرفه: " + (s.price ? formatMoney_(s.price) : "توافقی") +
    "\n\nقیمت جدید را به تومان بفرست (فقط عدد). عدد ۰ یعنی «توافقی».",
    { inline_keyboard: [[{ text: "↩️ برگشت به قیمت تعرفه", callback_data: "pdef:" + sid }], [{ text: "🔙 لغو", callback_data: "pcat:" + s.cat + ":0" }]] });
}

function saveSvcPriceFromAdmin_(message, sid, text) {
  const chatId = String(message.chat.id);
  const n = parseNumber_(text);
  if (n === null || n < 0) return sendMessage_(chatId, "فقط عدد بفرست (به تومان). ۰ یعنی توافقی.");
  saveSvcPrice_(sid, Math.round(n));
  clearSession_(String(message.from.id));
  const s = svcById_(sid);
  sendMessage_(chatId, "✅ قیمت «" + s.title + "» شد: " + priceText_(s),
    { inline_keyboard: [[{ text: "✏️ ادامه ویرایش", callback_data: "pcat:" + s.cat + ":0" }]] });
}

function saveSvcPrice_(sid, price) {
  const sheet = getSheet_(APP.SHEETS.SVC_PRICES);
  const rows = readTable_(APP.SHEETS.SVC_PRICES);
  const s = svcById_(sid);
  const existing = rows.filter(function(r) { return String(r.service_id) === sid; })[0];
  if (existing) {
    updateObject_(APP.SHEETS.SVC_PRICES, existing._row, { price: price, updated_at: new Date() });
  } else {
    sheet.appendRow([sid, s ? s.title : "", price, new Date()]);
  }
  invalidatePrices_();
}

function resetSvcPrice_(chatId, from, sid) {
  const s = svcById_(sid);
  if (!s) return;
  const sheet = getSheet_(APP.SHEETS.SVC_PRICES);
  const rows = readTable_(APP.SHEETS.SVC_PRICES).filter(function(r) { return String(r.service_id) === sid; });
  rows.reverse().forEach(function(r) { sheet.deleteRow(r._row); });
  invalidatePrices_();
  clearSession_(String(from.id));
  sendMessage_(chatId, "✅ قیمت «" + s.title + "» به تعرفه برگشت: " + priceText_(s),
    { inline_keyboard: [[{ text: "✏️ ادامه ویرایش", callback_data: "pcat:" + s.cat + ":0" }]] });
}

function invalidatePrices_() {
  MEMO_.prices = null;
  CacheService.getScriptCache().remove("svc_prices_v1");
}

// ---------- گزارش فروش ----------

function showReportMenu_(chatId) {
  sendMessage_(chatId, "📊 گزارش فروش (سفارش‌های پرداخت‌شده) — تاریخ شمسی:", {
    inline_keyboard: [
      [{ text: "📅 امروز", callback_data: "rep:day" }, { text: "🗓 این ماه", callback_data: "rep:month" }],
      [{ text: "🗓 ماه قبل", callback_data: "rep:pmonth" }, { text: "📆 امسال", callback_data: "rep:year" }],
      [{ text: "📥 خروجی اکسل این ماه", callback_data: "xls:month" }]
    ]
  });
}

function toMs_(v) {
  if (!v) return 0;
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

function buildReport_(kind) {
  const per = period_(kind);
  if (!per) return null;
  const rows = [];
  readTable_(APP.SHEETS.SVC_ORDERS).forEach(function(o) {
    if (["approved", "done"].indexOf(String(o.status)) === -1) return;
    const t = toMs_(o.paid_at) || toMs_(o.created_at);
    if (t < per.start || t >= per.end) return;
    rows.push({
      id: o.order_id, time: t, title: o.service_title || o.service_id,
      cat: categoryTitle_(o.category), customer: o.customer_name || "",
      status: o.status === "done" ? "انجام شد" : "در حال انجام",
      base: (Number(o.amount) || 0) + (Number(o.discount) || 0),
      discount: Number(o.discount) || 0, amount: Number(o.amount) || 0, rating: o.rating || ""
    });
  });
  getAllOrders_().forEach(function(o) {
    if (["confirmed", "shipped", "completed"].indexOf(o.status) === -1) return;
    const t = toMs_(o.updatedAt) || toMs_(o.createdAt);
    if (t < per.start || t >= per.end) return;
    rows.push({
      id: o.orderId, time: t, title: o.productName, cat: "🛍 محصولات", customer: o.customerName,
      status: statusLabel_(o.status), base: o.total, discount: 0, amount: o.total, rating: ""
    });
  });
  rows.sort(function(a, b) { return a.time - b.time; });

  const agg = function(keyFn) {
    const m = {};
    rows.forEach(function(r) {
      const k = keyFn(r);
      if (!m[k]) m[k] = [0, 0];
      m[k][0] += 1;
      m[k][1] += r.amount;
    });
    return Object.keys(m).map(function(k) { return [k, m[k][0], m[k][1]]; });
  };
  const total = rows.reduce(function(a, r) { return a + r.amount; }, 0);
  const disc = rows.reduce(function(a, r) { return a + r.discount; }, 0);
  return {
    kind: kind, title: per.title, rows: rows, count: rows.length, total: total, discount: disc,
    avg: rows.length ? Math.floor(total / rows.length) : 0,
    bySvc: agg(function(r) { return r.title; }).sort(function(a, b) { return b[2] - a[2]; }),
    byCat: agg(function(r) { return r.cat; }).sort(function(a, b) { return b[2] - a[2]; }),
    byDay: agg(function(r) {
      const j = jalaliOf_(new Date(r.time));
      return kind === "year" ? J_MONTHS_[j[1] - 1] + " " + j[0] : j[0] + "/" + pad2_(j[1]) + "/" + pad2_(j[2]);
    })
  };
}

function fmtNum_(n) {
  return String(Math.round(Number(n || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, "٬");
}

function reportText_(rep) {
  const t = [
    "📈 گزارش فروش — " + rep.title, "",
    "🧾 تعداد سفارش پرداخت‌شده: " + rep.count,
    "💰 جمع فروش: " + fmtNum_(rep.total) + " تومان",
    "🎁 جمع تخفیف‌ها: " + fmtNum_(rep.discount) + " تومان",
    "📊 میانگین هر سفارش: " + fmtNum_(rep.avg) + " تومان"
  ];
  if (rep.bySvc.length) {
    t.push("", "🔥 پرفروش‌ترین خدمات:");
    rep.bySvc.slice(0, 10).forEach(function(x, i) { t.push("  " + (i + 1) + ". " + x[0] + ": " + x[1] + " — " + fmtNum_(x[2])); });
  }
  if (rep.byCat.length) {
    t.push("", "🗂 به تفکیک دسته:");
    rep.byCat.slice(0, 8).forEach(function(x) { t.push("  • " + x[0] + ": " + x[1] + " — " + fmtNum_(x[2])); });
  }
  if (rep.byDay.length > 1) {
    t.push("", rep.kind === "year" ? "📆 روند ماهانه:" : "📅 روند روزانه:");
    rep.byDay.slice(-12).forEach(function(x) { t.push("  • " + x[0] + ": " + x[1] + " — " + fmtNum_(x[2])); });
  }
  return t.join("\n");
}

function sendReport_(chatId, kind) {
  if (["day", "month", "pmonth", "year"].indexOf(kind) === -1) kind = "day";
  const rep = buildReport_(kind);
  sendMessage_(chatId, reportText_(rep), {
    inline_keyboard: [[{ text: "📥 خروجی اکسل همین گزارش", callback_data: "xls:" + kind }]]
  });
}

function reportTables_(rep) {
  const store = getSetting_("STORE_NAME") || DT.STORE_NAME;
  return {
    summary: [
      ["گزارش فروش " + store + " — " + rep.title, ""],
      ["تعداد سفارش", rep.count],
      ["جمع فروش (تومان)", rep.total],
      ["جمع تخفیف (تومان)", rep.discount],
      ["میانگین هر سفارش (تومان)", rep.avg],
      ["ساخته‌شده در", jstr_(new Date())]
    ],
    detail: [["شماره سفارش", "تاریخ و ساعت", "خدمت/محصول", "دسته", "مشتری", "وضعیت", "مبلغ پایه", "تخفیف", "مبلغ پرداختی (تومان)", "امتیاز"]]
      .concat(rep.rows.map(function(r) {
        return [r.id, jstr_(new Date(r.time)), r.title, r.cat, r.customer, r.status, r.base, r.discount, r.amount, r.rating];
      })),
    services: [["خدمت", "تعداد", "مبلغ (تومان)"]].concat(rep.bySvc),
    cats: [["دسته", "تعداد", "مبلغ (تومان)"]].concat(rep.byCat),
    days: [["روز/ماه", "تعداد", "مبلغ (تومان)"]].concat(rep.byDay)
  };
}

// گزارش را در شیت Reports همین فایل هم می‌نویسد
function writeReportsSheet_(rep) {
  const sheet = getSheet_(APP.SHEETS.REPORTS);
  const tb = reportTables_(rep);
  sheet.clear();
  let r = 1;
  const put = function(table) {
    if (!table.length) return;
    const width = table.reduce(function(a, row) { return Math.max(a, row.length); }, 0);
    const padded = table.map(function(row) {
      const x = row.slice();
      while (x.length < width) x.push("");
      return x;
    });
    sheet.getRange(r, 1, padded.length, width).setValues(padded);
    sheet.getRange(r, 1, 1, width).setFontWeight("bold");
    r += padded.length + 1;
  };
  put(tb.summary);
  put(tb.services);
  put(tb.cats);
  put(tb.detail);
  try { sheet.setRightToLeft(true); } catch (e) {}
  return sheet;
}

function reportXlsxBlob_(rep, fname) {
  const tb = reportTables_(rep);
  const tmp = SpreadsheetApp.create(fname);
  const tmpId = tmp.getId();
  try {
    const sheets = [["خلاصه", tb.summary], ["سفارش‌ها", tb.detail], ["خدمات", tb.services], ["دسته‌ها", tb.cats], ["روند", tb.days]];
    sheets.forEach(function(pair, i) {
      const sh = i === 0 ? tmp.getSheets()[0] : tmp.insertSheet(pair[0]);
      if (i === 0) sh.setName(pair[0]);
      const data = pair[1];
      const width = data.reduce(function(a, row) { return Math.max(a, row.length); }, 1);
      const padded = data.map(function(row) { const x = row.slice(); while (x.length < width) x.push(""); return x; });
      sh.getRange(1, 1, padded.length, width).setValues(padded);
      sh.getRange(1, 1, 1, width).setFontWeight("bold").setBackground("#0A2540").setFontColor("#FFFFFF");
      try { sh.setRightToLeft(true); } catch (e) {}
      sh.setFrozenRows(1);
      sh.autoResizeColumns(1, width);
    });
    SpreadsheetApp.flush();
    const resp = UrlFetchApp.fetch("https://docs.google.com/spreadsheets/d/" + tmpId + "/export?format=xlsx", {
      headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true
    });
    if (resp.getResponseCode() !== 200) throw new Error("export " + resp.getResponseCode());
    return resp.getBlob().setName(fname + ".xlsx");
  } finally {
    try { DriveApp.getFileById(tmpId).setTrashed(true); } catch (e) { console.error(e); }
  }
}

function reportCsvBlob_(rep, fname) {
  const rows = reportTables_(rep).detail;
  const csv = rows.map(function(r) {
    return r.map(function(c) {
      const s = String(c === null || c === undefined ? "" : c);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(",");
  }).join("\r\n");
  return Utilities.newBlob("\ufeff" + csv, "text/csv", fname + ".csv");
}

function sendReportExcel_(chatId, kind) {
  if (["day", "month", "pmonth", "year"].indexOf(kind) === -1) kind = "month";
  const rep = buildReport_(kind);
  writeReportsSheet_(rep);
  const fname = "sales_" + kind + "_" + rep.title.replace(/[\s\/]+/g, "_");
  let blob = null;
  try {
    blob = reportXlsxBlob_(rep, fname);
  } catch (e) {
    console.error("xlsx: " + e);
    blob = reportCsvBlob_(rep, fname);
  }
  const r = sendDocumentBlob_(chatId, blob, "📎 گزارش فروش " + rep.title + " — " + (getSetting_("STORE_NAME") || DT.STORE_NAME));
  let url = "";
  try { url = getDatabase_().getUrl(); } catch (e) {}
  sendMessage_(chatId, (r.ok ? "✅ فایل گزارش ارسال شد." : "⚠️ ارسال فایل ممکن نشد: " + (r.description || "")) +
    "\n📄 همین گزارش در برگه‌ی «Reports» گوگل‌شیت هم نوشته شد" + (url ? ":\n" + url : "."));
}

// ---------- آمار ----------

function showStats_(chatId) {
  const orders = readTable_(APP.SHEETS.SVC_ORDERS);
  const users = broadcastTargets_().length;
  const today = period_("day");
  const month = period_("month");
  const sold = function(per) {
    let c = 0, s = 0;
    orders.forEach(function(o) {
      if (["approved", "done"].indexOf(String(o.status)) === -1) return;
      const t = toMs_(o.paid_at) || toMs_(o.created_at);
      if (t >= per.start && t < per.end) { c++; s += Number(o.amount) || 0; }
    });
    return [c, s];
  };
  const newToday = orders.filter(function(o) {
    const t = toMs_(o.created_at);
    return t >= today.start && t < today.end;
  }).length;
  const count = function(st) { return orders.filter(function(o) { return o.status === st; }).length; };
  const ratings = orders.filter(function(o) { return Number(o.rating) > 0; });
  const avg = ratings.length ? (ratings.reduce(function(a, o) { return a + Number(o.rating); }, 0) / ratings.length).toFixed(1) : "—";
  const top = {};
  orders.forEach(function(o) {
    if (["approved", "done"].indexOf(String(o.status)) !== -1) top[o.service_title] = (top[o.service_title] || 0) + 1;
  });
  const tops = Object.keys(top).sort(function(a, b) { return top[b] - top[a]; }).slice(0, 3)
    .map(function(k) { return "  • " + k + ": " + top[k]; }).join("\n") || "  —";
  const d = sold(today), m = sold(month);
  sendMessage_(chatId,
    "📈 آمار " + (getSetting_("STORE_NAME") || DT.STORE_NAME) + "\n\n" +
    "👥 کاربران: " + users + "\n" +
    "🆕 سفارش‌های ثبت‌شده امروز: " + newToday + "\n" +
    "💰 فروش امروز: " + d[0] + " سفارش — " + fmtNum_(d[1]) + " تومان\n" +
    "🗓 فروش " + month.title + ": " + m[0] + " سفارش — " + fmtNum_(m[1]) + " تومان\n\n" +
    "⏳ رسید منتظر بررسی: " + count("awaiting_review") + "\n" +
    "💰 منتظر تعیین قیمت: " + count("awaiting_quote") + "\n" +
    "🛠 در حال انجام: " + count("approved") + "\n" +
    "🧾 منتظر پرداخت مشتری: " + count("awaiting_payment") + "\n\n" +
    "⭐ میانگین امتیاز: " + avg + " (" + ratings.length + " رأی)\n🔥 پرطرفدارها:\n" + tops,
    { inline_keyboard: [[{ text: "🗂 صف کارها", callback_data: "squeue" }]] });
}

// ---------- پیام همگانی ----------

function broadcastTargets_() {
  const adminId = getSetting_("ADMIN_ID");
  const out = [];
  const seen = {};
  readTable_(APP.SHEETS.USERS).forEach(function(u) {
    const c = String(u.chat_id || u.user_id);
    if (!c || c === adminId || seen[c]) return;
    seen[c] = 1;
    out.push(c);
  });
  return out;
}

function previewBroadcast_(message) {
  const chatId = String(message.chat.id);
  const n = broadcastTargets_().length;
  setSession_(message.from, "ADMIN_BROADCAST_CONFIRM", { fromChat: chatId, mid: message.message_id });
  sendMessage_(chatId, "این پیام برای " + n + " نفر فرستاده شود؟", {
    inline_keyboard: [[{ text: "✅ بله، بفرست", callback_data: "bcgo" }, { text: "❌ نه", callback_data: "bcno" }]]
  });
}

function runBroadcastFromSession_(from, chatId) {
  const s = getSession_(String(from.id));
  if (!s || s.state !== "ADMIN_BROADCAST_CONFIRM") return sendMessage_(chatId, "پیامی برای ارسال پیدا نشد. دوباره «📣 پیام همگانی» را بزن.");
  clearSession_(String(from.id));
  startBroadcast_(chatId, { fromChat: s.data.fromChat, mid: s.data.mid });
}

function startBroadcast_(adminChat, content) {
  const job = { adminChat: String(adminChat), fromChat: content.fromChat || "", mid: content.mid || "", text: content.text || "",
                targets: broadcastTargets_(), offset: 0, sent: 0, failed: 0 };
  sendMessage_(adminChat, "📣 ارسال برای " + job.targets.length + " نفر شروع شد…");
  runBroadcastChunk_(job, 20000);
}

// Apps Script حداکثر ۶ دقیقه وقت دارد؛ بقیه‌ی ارسال با Trigger یک دقیقه بعد ادامه پیدا می‌کند
function runBroadcastChunk_(job, budgetMs) {
  const started = Date.now();
  const store = getSetting_("STORE_NAME") || DT.STORE_NAME;
  while (job.offset < job.targets.length && Date.now() - started < budgetMs) {
    const to = job.targets[job.offset];
    let ok;
    if (job.mid) {
      ok = !!copyMessage_(to, job.fromChat, job.mid);
    } else {
      const r = sendMessage_(to, "📣 " + store + "\n" + job.text);
      if (!r.ok && r.error_code === 429 && r.parameters && r.parameters.retry_after) {
        Utilities.sleep(Math.min(30, r.parameters.retry_after) * 1000);
        continue;
      }
      ok = !!r.ok;
    }
    if (ok) job.sent++; else job.failed++;
    job.offset++;
    Utilities.sleep(40);
  }
  const props = PropertiesService.getScriptProperties();
  if (job.offset < job.targets.length) {
    props.setProperty("BC_JOB", JSON.stringify(job));
    ScriptApp.newTrigger("continueBroadcast").timeBased().after(60 * 1000).create();
    sendMessage_(job.adminChat, "⏳ " + job.sent + " از " + job.targets.length + " ارسال شد؛ بقیه تا چند دقیقه‌ی دیگر خودکار ارسال می‌شود.");
  } else {
    props.deleteProperty("BC_JOB");
    sendMessage_(job.adminChat, "✅ پیام همگانی برای " + job.sent + " نفر ارسال شد." + (job.failed ? " (" + job.failed + " نفر ربات را بسته‌اند)" : ""));
  }
}

function continueBroadcast() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === "continueBroadcast") ScriptApp.deleteTrigger(t);
  });
  const raw = PropertiesService.getScriptProperties().getProperty("BC_JOB");
  if (!raw) return;
  runBroadcastChunk_(JSON.parse(raw), 270000);
}

// ---------- کارهای خودکار: یادآوری پرداخت، لغو سفارش رهاشده، پاک‌سازی حریم خصوصی ----------

function installHousekeeping() {
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === "digitechHousekeeping") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("digitechHousekeeping").timeBased().everyMinutes(30).create();
  try {
    SpreadsheetApp.getUi().alert("✅ هر ۳۰ دقیقه: یادآوری پرداخت، لغو سفارش‌های پرداخت‌نشده بعد از " + DT.EXPIRE_AFTER_HOURS +
      " ساعت و پاک‌سازی مدارک سفارش‌های تمام‌شده بعد از " + DT.PRIVACY_DAYS + " روز.");
  } catch (e) {}
}

function digitechHousekeeping() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const now = Date.now();
    readTable_(APP.SHEETS.SVC_ORDERS).forEach(function(o) {
      const created = toMs_(o.created_at);
      if (o.status === "awaiting_payment") {
        if (created && now - created > DT.EXPIRE_AFTER_HOURS * 3600000) {
          updateObject_(APP.SHEETS.SVC_ORDERS, o._row, { status: "cancelled", updated_at: new Date() });
          sendMessage_(String(o.chat_id || o.user_id), "⌛ سفارش " + o.order_id + " چون پرداخت نشد لغو شد. هر وقت خواستید دوباره ثبت کنید.");
        } else if (!o.reminded && created && now - created > DT.REMIND_AFTER_MIN * 60000) {
          updateObject_(APP.SHEETS.SVC_ORDERS, o._row, { reminded: 1 });
          sendMessage_(String(o.chat_id || o.user_id),
            "⏰ یادآوری: سفارش " + o.order_id + " منتظر پرداخت " + formatMoney_(o.amount) + " است. بعد از واریز، عکس رسید را بفرستید.",
            { inline_keyboard: [[{ text: "🧾 فاکتور", callback_data: "inv:" + o.order_id }], [{ text: "❌ لغو سفارش", callback_data: "ocancel:" + o.order_id }]] });
        }
      }
      if (["done", "cancelled"].indexOf(String(o.status)) !== -1 && o.fields_json && o.fields_json !== "{}") {
        const ref = toMs_(o.done_at) || toMs_(o.updated_at) || created;
        if (ref && now - ref > DT.PRIVACY_DAYS * 86400000) wipeSvcDocs_(o.order_id, false);
      }
    });
  } finally {
    lock.releaseLock();
  }
}

const path = require("path"), assert = require("assert");
const { load } = require("./mock");
const fs = require("fs");
const dir = fs.existsSync(path.join(__dirname, "..", "Code.gs")) ? path.join(__dirname, "..") : path.join(__dirname, "..", "..", "digitech_gas");
const single = process.argv[2] === "allinone";
const files = single ? ["AllInOne.gs"] : ["Config.gs", "Services.gs", "Jalali.gs", "Code.gs", "Cafenet.gs", "AdminExtra.gs", "Assistant.gs"];
const { env, ctx } = load(files.map(f => path.join(dir, f)));
const ADMIN = 111, CUST = 222, CUST2 = 333;
let upd = 1, msgId = 5000;
function fresh() { ctx.MEMO_ = { settings: null, sessions: {}, headers: {}, db: null, sheets: {} }; }
function post(update) { fresh(); update.update_id = upd++; const n = env.calls.length; ctx.doPost({ postData: { contents: JSON.stringify(update) } }); assert.deepStrictEqual(env.errors, [], "errors: " + env.errors.join("\n")); return env.calls.slice(n); }
function msg(uid, extra) { const m = Object.assign({ message_id: ++msgId, chat: { id: uid, type: "private" }, from: { id: uid, first_name: "U" + uid, username: "u" + uid } }, extra); return post({ message: m }); }
function text(uid, t) { return msg(uid, { text: t }); }
function photo(uid, cap) { return msg(uid, { photo: [{ file_id: "small" }, { file_id: "PH" + msgId }], caption: cap }); }
function doc(uid) { return msg(uid, { document: { file_id: "DOC" + msgId } }); }
function cb(uid, data) { return post({ callback_query: { id: "q" + upd, data, from: { id: uid, first_name: "U" + uid }, message: { message_id: 1, chat: { id: uid } } } }); }
function sent(calls, to) { return calls.filter(c => c.method === "sendMessage" && (!to || c.payload.chat_id === String(to))).map(c => c.payload.text); }
function has(calls, to, re) { const t = sent(calls, to); assert.ok(t.some(x => re.test(x)), "expected " + re + " to " + to + " in:\n" + t.join("\n---\n")); }
function svcRow(oid) { fresh(); return ctx.getSvcOrder_(oid); }
let r;

// ---- setup like the video ----
ctx.setupProject();
env.props.BOT_TOKEN = "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZ";
env.uiAnswers.push("https://script.google.com/macros/s/AKfyc123/exec");
ctx.connectWebhook();
assert.ok(env.calls.some(c => c.method === "setWebhook"), "setWebhook");
assert.ok(env.calls.some(c => c.method === "setMyName" && /دیجی تک/.test(c.payload.name)), "setMyName");
assert.ok(env.calls.some(c => c.method === "setMyDescription") && env.calls.some(c => c.method === "setMyShortDescription"));
fresh(); const code = ctx.getSetting_("CLAIM_CODE");
console.log("setup ok, claim code", code);

// customer before claim
r = text(CUST, "/start"); has(r, CUST, /راه‌اندازی نشده/);

// ---- claim + wizard ----
r = text(ADMIN, "/claim 000000"); has(r, ADMIN, /درست نیست/);
r = text(ADMIN, "/claim " + code); has(r, ADMIN, /مدیریت فروشگاه به نام شما ثبت شد/);
r = text(ADMIN, "رد کردن"); has(r, ADMIN, /شماره کارت/);
r = text(ADMIN, "۶۰۳۷-۰۰۰۰-۰۰۰۰-۰۰۰۰"); has(r, ADMIN, /صاحب کارت/);
r = text(ADMIN, "عباس حبیبی"); has(r, ADMIN, /هزینه ارسال/);
r = text(ADMIN, "۰"); has(r, ADMIN, /خوش‌آمدگویی/);
r = text(ADMIN, "رد کردن"); has(r, ADMIN, /راه‌اندازی شد/);
fresh(); assert.strictEqual(ctx.getSetting_("STORE_NAME"), "کافینت آنلاین دیجی تک");
assert.strictEqual(ctx.getSetting_("CARD_NUMBER"), "6037-0000-0000-0000");
console.log("claim + wizard ok");

// ---- customer main menu ----
r = text(CUST, "/start"); has(r, CUST, /کافینت آنلاین دیجی تک/);
const kb = r.find(c => c.method === "sendMessage").payload.reply_markup.keyboard.flat().map(b => b.text);
["🗂 خدمات کافی‌نت", "🛍 محصولات", "🔎 جستجو", "📎 ارسال مدارک برای سفارش", "📦 سفارش‌های من", "💬 پشتیبانی", "❓ سؤالات متداول", "🤖 دستیار"].forEach(b => assert.ok(kb.includes(b), "menu " + b));
r = text(CUST, "🗂 خدمات کافی‌نت"); assert.ok(r.find(c => c.payload.reply_markup && c.payload.reply_markup.inline_keyboard.length === 7), "14 cats in 7 rows");
r = cb(CUST, "cat:tax:0"); has(r, CUST, /صفحه 1 از 4/);
r = cb(CUST, "cat:tax:1"); has(r, CUST, /صفحه 2 از 4/);
r = cb(CUST, "svc:soe_pishine"); has(r, CUST, /گواهی عدم سوء پیشینه[\s\S]*150,000 تومان/);

// ---- order with fields + 2 doc photos ----
r = cb(CUST, "sord:soe_pishine"); has(r, CUST, /سفارش DT\d{6}/); has(r, CUST, /\(1 از 5\).*نام و نام خانوادگی/);
const oid = sent(r, CUST).join("\n").match(/DT\d{6}/)[0];
r = text(CUST, "علی رضایی"); has(r, CUST, /کد ملی/);
r = text(CUST, "۱۲۳۴۵۶۷۸۹۰"); has(r, CUST, /شماره موبایل/);
r = text(CUST, "09140000000"); has(r, CUST, /عکس کارت ملی/);
r = text(CUST, "متن به جای عکس"); has(r, CUST, /عکس یا فایل بفرستید/);
r = cb(CUST, "fnext"); has(r, CUST, /اول عکس یا فایل/);
r = photo(CUST); has(r, CUST, /1 عکس\/فایل/); const docMid1 = msgId;
r = photo(CUST); has(r, CUST, /2 عکس\/فایل/); const docMid2 = msgId;
r = cb(CUST, "fnext"); has(r, CUST, /علت درخواست/);
r = text(CUST, "استخدام"); 
let inv = r.filter(c => c.method === "sendMessage" && /فاکتور سفارش/.test(c.payload.text))[0];
assert.ok(inv, "invoice sent"); assert.strictEqual(inv.payload.parse_mode, "HTML");
assert.ok(/6037-0000-0000-0000/.test(inv.payload.text) && /عباس حبیبی/.test(inv.payload.text) && /بعد از پرداخت، عکس رسید را بفرستید/.test(inv.payload.text) && /150,000 تومان/.test(inv.payload.text) && new RegExp(oid).test(inv.payload.text), "invoice content");
assert.ok(/عکس کارت ملی: \(2 فایل/.test(inv.payload.text), "fields in invoice");
let o = svcRow(oid); assert.strictEqual(o.status, "awaiting_payment"); assert.strictEqual(Number(o.amount), 150000);
console.log("--- invoice ---\n" + inv.payload.text.replace(/<[^>]+>/g, "") + "\n---------------");

// discount code
r = cb(CUST, "disc:" + oid); has(r, CUST, /کد تخفیف را بفرستید/);
r = text(CUST, "bad"); has(r, CUST, /معتبر نیست/);
r = cb(CUST, "disc:" + oid); r = text(CUST, "digi10"); has(r, CUST, /10٪ اعمال شد/); has(r, CUST, /135,000 تومان/);
o = svcRow(oid); assert.strictEqual(Number(o.amount), 135000);

// receipt (with cache eviction to test sheet fallback)
for (const k of Object.keys(env.cache)) if (k.startsWith("sess_")) delete env.cache[k];
r = photo(CUST); has(r, CUST, /رسید سفارش .* دریافت شد/); has(r, ADMIN, /رسید جدید/); has(r, ADMIN, /علی رضایی/);
const copies = r.filter(c => c.method === "copyMessage" && c.payload.chat_id === String(ADMIN));
assert.strictEqual(copies.length, 3, "2 docs + receipt copied to admin");
assert.ok(r.some(c => c.payload.reply_markup && JSON.stringify(c.payload.reply_markup).includes("sok:" + oid)));
assert.strictEqual(svcRow(oid).status, "awaiting_review");

// admin confirm
r = cb(ADMIN, "sok:" + oid); has(r, CUST, /پرداخت تأیید شد/); has(r, ADMIN, /تأیید شد/);
assert.ok(JSON.stringify(r).includes("scode:" + oid) && JSON.stringify(r).includes("ssend:" + oid) && JSON.stringify(r).includes("sdone:" + oid));
// OTP relay
r = cb(ADMIN, "scode:" + oid); has(r, CUST, /کد تأیید به گوشی شما پیامک شده/);
r = text(CUST, "۴۵۶۷۸"); has(r, ADMIN, /کد ارسالی مشتری/); has(r, CUST, /کد دریافت شد/);
// send result
r = cb(ADMIN, "ssend:" + oid); has(r, ADMIN, /نتیجه/);
r = doc(ADMIN); assert.ok(r.some(c => c.method === "copyMessage" && c.payload.chat_id === String(CUST)), "result copied to customer"); has(r, CUST, /نتیجه سفارش/);
// done -> docs deleted
r = cb(ADMIN, "sdone:" + oid);
has(r, CUST, /انجام شد/); has(r, CUST, /حریم خصوصی/);
const dels = r.filter(c => c.method === "deleteMessage");
const delCust = dels.filter(c => c.payload.chat_id === String(CUST)).map(c => c.payload.message_id);
assert.ok(delCust.includes(docMid1) && delCust.includes(docMid2), "customer docs deleted " + delCust);
assert.ok(dels.filter(c => c.payload.chat_id === String(ADMIN)).length >= 2, "admin copies deleted");
o = svcRow(oid); assert.strictEqual(o.status, "done"); assert.strictEqual(o.fields_json, "{}"); assert.ok(o.receipt_file_id, "receipt kept");
fresh(); assert.strictEqual(ctx.readTable_("OrderDocs").filter(x => x.order_id === oid).length, 0);
r = cb(CUST, "rate:" + oid + ":5"); has(r, CUST, /سپاس/); assert.strictEqual(Number(svcRow(oid).rating), 5);
console.log("order flow ok:", oid, "deleted", dels.length, "messages");

// ---- reports ----
r = cb(ADMIN, "rep:day"); has(r, ADMIN, /تعداد سفارش پرداخت‌شده: 1/); has(r, ADMIN, /135٬000/); has(r, ADMIN, /گواهی عدم سوء پیشینه/);
console.log("--- report ---\n" + sent(r, ADMIN)[0] + "\n--------------");
r = cb(ADMIN, "rep:month"); has(r, ADMIN, /تعداد سفارش پرداخت‌شده: 1/);
r = cb(ADMIN, "rep:year"); has(r, ADMIN, /سال 14/);
r = cb(ADMIN, "xls:day"); assert.ok(r.some(c => c.method === "sendDocument" && c.payload.document && c.payload.document.name.endsWith(".xlsx")), "xlsx sent");
fresh(); assert.ok(ctx.getSheet_("Reports").getLastRow() > 5, "Reports sheet written");
r = text(ADMIN, "/report month"); has(r, ADMIN, /گزارش فروش/);

// ---- quote flow (price null) ----
r = cb(CUST2, "sord:dadkhast"); const oid2 = sent(r, CUST2).join("\n").match(/DT\d{6}/)[0];
let guard = 0;
while (guard++ < 10) {
  fresh(); const s = ctx.getSession_(String(CUST2)); if (!s) break;
  const f = ctx.svcFields_(ctx.svcById_("dadkhast"))[s.data.step];
  if (f[1] === "file") { photo(CUST2); cb(CUST2, "fnext"); } else text(CUST2, "مقدار " + guard);
}
o = svcRow(oid2); assert.strictEqual(o.status, "awaiting_quote");
r = cb(ADMIN, "quote:" + oid2); has(r, ADMIN, /مبلغ سفارش/);
r = text(ADMIN, "۲۵۰٬۰۰۰"); has(r, ADMIN, /250,000/); assert.ok(sent(r, CUST2).some(t => /فاکتور سفارش/.test(t) && /250,000/.test(t)), "quote invoice");
r = doc(CUST2); has(r, ADMIN, /رسید جدید/);
r = text(ADMIN, "/no " + oid2); has(r, CUST2, /تأیید نشد/);
r = photo(CUST2); has(r, ADMIN, /رسید جدید/);
r = text(ADMIN, "/ok " + oid2); has(r, CUST2, /پرداخت تأیید شد/);
r = text(ADMIN, "/wipe " + oid2); has(r, ADMIN, /حذف شد/);
console.log("quote flow ok:", oid2);

// ---- optional doc skip, search, assistant, faq, my orders, extra docs, support ----
r = cb(CUST, "sord:sana_pass"); 
text(CUST, "نام"); text(CUST, "123"); r = text(CUST, "0914"); has(r, CUST, /اختیاری/);
assert.ok(JSON.stringify(r).includes("fskip"));
r = cb(CUST, "fskip"); has(r, CUST, /فاکتور سفارش/);
const oid3 = sent(r, CUST).join("\n").match(/DT\d{6}/)[0];
r = text(CUST, "📎 ارسال مدارک برای سفارش"); assert.ok(JSON.stringify(r).includes("docs:" + oid3));
r = cb(CUST, "docs:" + oid3); r = photo(CUST); has(r, CUST, /دریافت شد \(1\)/); assert.ok(r.some(c => c.method === "copyMessage" && c.payload.chat_id === String(ADMIN)));
r = cb(CUST, "docsend"); has(r, CUST, /به کارشناس رسید/);
r = text(CUST, "سوءپیشینه"); has(r, CUST, /این خدمات پیدا شد/);
r = text(CUST, "🤖 دستیار"); r = text(CUST, "برای وام ازدواج چه مدارکی لازم است"); has(r, CUST, /🤖 ✅ .*ازدواج/);
r = text(CUST, "❓ سؤالات متداول"); has(r, CUST, /سؤالات متداول/);
r = text(CUST, "📦 سفارش‌های من"); has(r, CUST, new RegExp(oid)); has(r, CUST, new RegExp(oid3));
r = text(CUST, oid.toLowerCase()); has(r, CUST, /انجام شد/);
r = text(CUST, "💬 پشتیبانی"); r = text(CUST, "سلام کارم چی شد؟"); has(r, ADMIN, /پیام جدید از مشتری/);
r = cb(ADMIN, "reply:" + CUST); r = text(ADMIN, "در حال انجام است"); assert.ok(r.some(c => c.method === "copyMessage" && c.payload.chat_id === String(CUST)));
r = cb(CUST, "ocancel:" + oid3); has(r, CUST, /لغو شد/);

// ---- admin: prices, stats, broadcast, settings, health, queue ----
r = text(ADMIN, "💰 قیمت خدمات"); assert.ok(JSON.stringify(r).includes("pcat:judicial:0"));
r = cb(ADMIN, "pcat:judicial:0"); r = cb(ADMIN, "pedit:sana"); has(r, ADMIN, /قیمت فعلی/);
r = text(ADMIN, "۱۲۰۰۰۰"); has(r, ADMIN, /120,000/);
r = cb(CUST, "svc:sana"); has(r, CUST, /120,000/);
r = text(ADMIN, "/setprice sana 0"); has(r, ADMIN, /توافقی/);
r = cb(ADMIN, "pdef:sana"); has(r, ADMIN, /به تعرفه برگشت/);
r = text(ADMIN, "📈 آمار"); has(r, ADMIN, /کاربران: 2/);
r = text(ADMIN, "📣 پیام همگانی"); r = text(ADMIN, "تخفیف ویژه"); has(r, ADMIN, /برای 2 نفر/);
r = cb(ADMIN, "bcgo"); assert.strictEqual(r.filter(c => c.method === "copyMessage").length, 2); has(r, ADMIN, /برای 2 نفر ارسال شد/);
r = text(ADMIN, "🗂 سفارش خدمات"); has(r, ADMIN, /صف کارهای کافی‌نت/);
r = cb(ADMIN, "so:" + oid2); has(r, ADMIN, /جزئیات سفارش/);
r = text(ADMIN, "⚙️ تنظیمات فروشگاه"); has(r, ADMIN, /ساعت کاری/);
r = cb(ADMIN, "setting:deldocs"); has(r, ADMIN, /خاموش/);
r = cb(ADMIN, "setting:deldocs"); has(r, ADMIN, /روشن/);
r = text(ADMIN, "🧪 بررسی سلامت ربات"); has(r, ADMIN, /ServiceOrders/);
r = text(CUST, "/stats"); assert.ok(!sent(r, CUST).some(t => /آمار/.test(t)), "customer can't use admin cmds");

// ---- master code product flow (physical, stock restore on reject; digital auto-delivery) ----
r = text(ADMIN, "➕ افزودن محصول"); text(ADMIN, "فلش ۳۲ گیگ"); text(ADMIN, "۲۵۰۰۰۰"); text(ADMIN, "رد کردن");
text(ADMIN, "📦 ارسال فیزیکی"); text(ADMIN, "رد کردن"); r = text(ADMIN, "5"); has(r, ADMIN, /پیش‌نمایش محصول/);
r = cb(ADMIN, "admin_add_confirm"); has(r, ADMIN, /منتشر شد/);
const pid = sent(r, ADMIN).join("").match(/P[0-9A-F]{8}/)[0];
r = text(CUST, "🛍 محصولات"); assert.ok(JSON.stringify(r).includes("view:" + pid));
r = cb(CUST, "buy:" + pid); has(r, CUST, /چند عدد/);
text(CUST, "2"); r = text(CUST, "علی"); has(r, CUST, /شماره تماس/);
r = msg(CUST, { contact: { phone_number: "+989140000000" } }); has(r, CUST, /آدرس/);
r = text(CUST, "تکاب"); has(r, CUST, /500,000 تومان/);
r = photo(CUST); has(r, CUST, /سفارش ثبت شد/);
fresh(); assert.strictEqual(ctx.getProductById_(pid).stock, 3);
const poid = ctx.getAllOrders_()[0].orderId;
r = cb(ADMIN, "oreject:" + poid); fresh(); assert.strictEqual(ctx.getProductById_(pid).stock, 5, "stock restored");
r = text(ADMIN, "➕ افزودن محصول"); text(ADMIN, "کتاب PDF"); text(ADMIN, "50000"); text(ADMIN, "کتاب آموزشی");
text(ADMIN, "📁 ارسال فایل"); text(ADMIN, "رد کردن"); doc(ADMIN); r = cb(ADMIN, "admin_add_confirm");
const pid2 = sent(r, ADMIN).join("").match(/P[0-9A-F]{8}/)[0];
cb(CUST, "buy:" + pid2); text(CUST, "علی"); text(CUST, "0914"); r = doc(CUST); has(r, CUST, /سفارش ثبت شد/);
fresh(); const poid2 = ctx.getAllOrders_().slice(-1)[0].orderId;
r = cb(ADMIN, "oconfirm:" + poid2); assert.ok(r.some(c => c.method === "sendDocument" && c.payload.chat_id === String(CUST)), "digital delivered");
r = cb(ADMIN, "atoggle:" + pid); r = cb(ADMIN, "aprice:" + pid); r = text(ADMIN, "300000"); has(r, ADMIN, /قیمت تغییر کرد/);
r = cb(ADMIN, "adelconfirm:" + pid); has(r, ADMIN, /حذف شد/);
console.log("master product flow ok");

// ---- housekeeping + duplicate update ----
fresh(); const t = ctx.readTable_("ServiceOrders");
// make one awaiting_payment order old
cb(CUST, "sord:sana_pass"); text(CUST, "a"); text(CUST, "b"); text(CUST, "c"); r = cb(CUST, "fskip");
const oid4 = sent(r, CUST).join("\n").match(/DT\d{6}/)[0];
fresh(); const o4 = ctx.getSvcOrder_(oid4); ctx.updateObject_("ServiceOrders", o4._row, { created_at: new Date(Date.now() - 3600 * 1000) });
let n0 = env.calls.length; fresh(); ctx.digitechHousekeeping(); has(env.calls.slice(n0), CUST, /یادآوری/);
fresh(); ctx.updateObject_("ServiceOrders", o4._row, { created_at: new Date(Date.now() - 25 * 3600 * 1000) });
n0 = env.calls.length; fresh(); ctx.digitechHousekeeping(); has(env.calls.slice(n0), CUST, /لغو شد/);
assert.strictEqual(svcRow(oid4).status, "cancelled");
n0 = env.calls.length; fresh(); ctx.doPost({ postData: { contents: JSON.stringify({ update_id: 1, message: { message_id: 1, chat: { id: CUST, type: "private" }, from: { id: CUST }, text: "/start" } }) } });
assert.strictEqual(env.calls.length, n0, "duplicate update ignored");

// ---- jalali ----
assert.deepStrictEqual(Array.from(ctx.g2j_(2026, 12, 25)), [1405, 10, 4]);
assert.deepStrictEqual(Array.from(ctx.g2j_(2025, 3, 21)), [1404, 1, 1]);
assert.deepStrictEqual(Array.from(ctx.j2g_(1405, 1, 1)), [2026, 3, 21]);
for (let i = 0; i < 2000; i++) { const d = new Date(Date.UTC(2020, 0, 1) + i * 86400000); const j = ctx.g2j_(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); const g = ctx.j2g_(j[0], j[1], j[2]); assert.deepStrictEqual(Array.from(g), [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()]); }
console.log("jalali ok; today", ctx.jstr_(new Date()));
console.log("\nALL TESTS PASSED (" + env.calls.length + " Telegram calls simulated" + (single ? ", AllInOne.gs" : "") + ")");

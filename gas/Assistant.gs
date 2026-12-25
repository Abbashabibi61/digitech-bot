// ===== دستیار هوشمند دیجی‌تک (ترجمه‌ی assistant.py) =====
// بدون هیچ کلیدی کار می‌کند (موتور داخلی). اگر مدیر با /setai یک سرویس سازگار با OpenAI وصل کند،
// جواب‌ها با هوش مصنوعی و بر پایه‌ی فهرست خدمات داده می‌شود. کلید در Script Properties ذخیره می‌شود، نه در شیت.

const AI_STOP_ = ("من میخوام می خواهم میخواهم برای چطور چگونه چیه چی کنم کنید باید لطفا لطفاً سلام یه یک رو را از به با در که " +
  "این اون آیا هست است دارم داری میشه می شود ممکنه خواستم میخواستم انجام بدم بدید ثبت چقدر قیمت هزینه مدارک مدرکی لازم چه").split(" ");

const AI_SYN_ = [
  ["سوپیشینه", "سوءپیشینه"], ["سو پیشینه", "سوءپیشینه"], ["عدالت", "ثنا"], ["دادگاه", "ثنا"], ["بیمه بیکاری", "بیکاری"],
  ["پاسپورت", "گذرنامه"], ["ماشین", "خودرو"], ["کپی", "فتوکپی"], ["چاپ", "پرینت"], ["عقد", "ازدواج"],
  ["رهن", "ودیعه"], ["جواز", "مجوز"]
];

function normFa_(t) {
  return String(t || "").replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ").replace(/ء/g, "")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

function aiRank_(text) {
  let t = normFa_(text);
  AI_SYN_.forEach(function(p) { t = t.split(normFa_(p[0])).join(normFa_(p[1])); });
  const words = t.split(" ").filter(function(w) { return w.length > 1 && AI_STOP_.indexOf(w) === -1; });
  const out = [];
  SERVICES.forEach(function(s) {
    const title = normFa_(s.title);
    const kw = normFa_((s.keywords || []).join(" "));
    const cat = normFa_(categoryTitle_(s.cat));
    let sc = 0;
    words.forEach(function(w) {
      if (title.indexOf(w) !== -1) sc += 3;
      else if (kw.indexOf(w) !== -1) sc += 2;
      else if (cat.indexOf(w) !== -1) sc += 1;
      else if (w.length > 3 && title.split(" ").some(function(x) { return x.indexOf(w.slice(0, -1)) !== -1; })) sc += 1;
    });
    if (t && title.indexOf(t) !== -1) sc += 5;
    if (sc) out.push([sc, s]);
  });
  out.sort(function(a, b) { return b[0] - a[0]; });
  return out.map(function(x) { return x[1]; });
}

function aiDescribe_(s) {
  const docs = svcFields_(s).filter(function(f) { return f[0].indexOf("اختیاری") === -1; }).map(function(f) { return f[0]; });
  const lines = ["✅ " + s.title, "💰 هزینه: " + priceText_(s)];
  if (s.eta) lines.push("⏱ زمان تقریبی: " + s.eta);
  lines.push("📋 چیزهایی که لازم است: " + docs.join("، "));
  if (s.note) lines.push("ℹ️ " + s.note);
  return lines.join("\n");
}

function aiLocalAnswer_(q) {
  const hits = aiRank_(q);
  if (!hits.length) {
    return { text: "متوجه نشدم دنبال کدام خدمت هستید 🤔 لطفاً با یکی دو کلمه بگویید، مثلاً «سوءپیشینه»، «وام ازدواج» یا «پرینت». " +
      "یا از «🗂 خدمات کافی‌نت» انتخاب کنید.", services: [] };
  }
  let txt = aiDescribe_(hits[0]) + "\n\nبرای ثبت سفارش دکمه‌ی زیر را بزنید.";
  if (hits.length > 1) txt += "\nشاید منظورتان یکی از گزینه‌های پایین هم باشد.";
  return { text: txt, services: hits.slice(0, 4) };
}

function aiConfig_() {
  const p = PropertiesService.getScriptProperties();
  return { base: p.getProperty("AI_BASE") || "", model: p.getProperty("AI_MODEL") || "", key: p.getProperty("AI_KEY") || "" };
}

function aiRemoteAnswer_(q) {
  const cfg = aiConfig_();
  if (!cfg.key || !cfg.base) return null;
  let cands = aiRank_(q).slice(0, 25);
  if (!cands.length) cands = SERVICES.slice(0, 40);
  const catalog = cands.map(function(s) {
    return s.id + " | " + s.title + " | " + priceText_(s) + " | مدارک: " +
      svcFields_(s).map(function(f) { return f[0]; }).join("، ") + (s.note ? " | " + s.note : "");
  }).join("\n");
  const shop = getSetting_("STORE_NAME") || DT.STORE_NAME;
  const sys = "تو دستیار هوشمند ربات " + shop + " هستی؛ یک کافی‌نت و دفتر خدمات آنلاین در ایران. فقط فارسی، کوتاه، مؤدب و دقیق جواب بده. " +
    "فقط از فهرست خدمات زیر قیمت بگو و قیمت نساز. اگر کاری در فهرست نبود بگو از «سایر خدمات» ثبت کنند تا قیمت اعلام شود. " +
    "پرداخت فقط کارت‌به‌کارت داخل ربات است. اطلاعات محرمانه مثل رمز کارت یا CVV2 هرگز نخواه. " +
    "در پایان، شناسه‌ی حداکثر ۳ خدمت مرتبط را این‌طور بنویس: [[id1,id2]]\n\nفهرست خدمات (شناسه | عنوان | قیمت | مدارک):\n" + catalog;
  try {
    const r = UrlFetchApp.fetch(cfg.base.replace(/\/+$/, "") + "/chat/completions", {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + cfg.key },
      payload: JSON.stringify({
        model: cfg.model || "gpt-4o-mini", temperature: 0.3, max_tokens: 500,
        messages: [{ role: "system", content: sys }, { role: "user", content: q }]
      }),
      muteHttpExceptions: true
    });
    const j = JSON.parse(r.getContentText());
    let ans = String(j.choices[0].message.content || "").trim();
    let ids = [];
    const m = ans.match(/\[\[([^\]]+)\]\]/);
    if (m) {
      ids = m[1].split(",").map(function(x) { return x.trim(); });
      ans = ans.replace(m[0], "").trim();
    }
    return { text: ans, services: ids.map(svcById_).filter(function(x) { return x; }).slice(0, 3) };
  } catch (e) {
    console.error("AI: " + e);
    return null;
  }
}

function assistantReply_(chatId, text) {
  const r = aiRemoteAnswer_(text) || aiLocalAnswer_(text);
  const rows = r.services.map(function(s) {
    return [{ text: "📝 " + truncate_(s.title, 40) + " — " + priceText_(s), callback_data: "svc:" + s.id }];
  });
  rows.push([{ text: "🗂 همه‌ی خدمات", callback_data: "cats" }]);
  sendMessage_(chatId, "🤖 " + r.text + "\n\n(سؤال دیگری دارید؟ همین‌جا بنویسید. برای خروج «❌ لغو عملیات».)", { inline_keyboard: rows });
}

function setAiConfig_(chatId, args) {
  const p = PropertiesService.getScriptProperties();
  if (args[0] === "off") {
    p.deleteProperty("AI_BASE"); p.deleteProperty("AI_MODEL"); p.deleteProperty("AI_KEY");
    return sendMessage_(chatId, "دستیار به موتور داخلی برگشت.");
  }
  if (args.length < 3) {
    const c = aiConfig_();
    return sendMessage_(chatId, "🤖 دستیار: " + (c.key ? "وصل به " + c.model + " ✅" : "موتور داخلی ✅ (بدون کلید)") +
      "\n\nبرای وصل کردن سرویس سازگار با OpenAI:\n/setai آدرس_API مدل کلید\nمثال: /setai https://api.example.ir/v1 gpt-4o-mini sk-xxxx\nقطع: /setai off");
  }
  p.setProperty("AI_BASE", args[0]);
  p.setProperty("AI_MODEL", args[1]);
  p.setProperty("AI_KEY", args[2]);
  const r = aiRemoteAnswer_("سلام، سوءپیشینه چقدر است؟");
  sendMessage_(chatId, r ? "✅ هوش مصنوعی وصل شد و جواب داد." :
    "⚠️ ذخیره شد ولی سرویس جواب نداد؛ آدرس/مدل/کلید را بررسی کنید. تا آن موقع موتور داخلی جواب می‌دهد.");
}

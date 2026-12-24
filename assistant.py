"""دستیار هوشمند دیجی‌تک.
بدون هیچ کلیدی کار می‌کند (موتور داخلی: فهم سؤال، پیدا کردن خدمت، قیمت، مدارک لازم و زمان).
اگر مدیر با /setai یک سرویس هوش مصنوعی سازگار با OpenAI وصل کند، جواب‌ها با هوش مصنوعی و بر پایه‌ی فهرست خدمات داده می‌شود.
"""
import re, json
try:
    import requests
except Exception:
    requests = None

STOP = set("من میخوام می خواهم میخواهم برای چطور چگونه چیه چی کنم کنید باید لطفا لطفاً سلام یه یک رو را از به با در که این اون آیا هست است دارم داری میشه می شود ممکنه خواستم میخواستم انجام بدم بدید ثبت".split())
SYN = {"سوپیشینه": "سوءپیشینه", "سو پیشینه": "سوءپیشینه", "عدالت": "ثنا", "دادگاه": "ثنا", "بیمه بیکاری": "بیکاری",
       "پاسپورت": "گذرنامه", "ماشین": "خودرو", "یارانه": "یارانه", "کپی": "فتوکپی", "چاپ": "پرینت", "پرینت": "پرینت",
       "دانشگاه": "دانشگاه", "عقد": "ازدواج", "اجاره": "اجاره", "رهن": "ودیعه", "جواز": "مجوز", "مالیات": "مالیات"}

def norm(t):
    t = (t or "").replace("ي", "ی").replace("ك", "ک").replace("\u200c", " ").replace("ء", "")
    return re.sub(r"\s+", " ", t).strip().lower()

def rank(text, services, cats):
    t = norm(text)
    for a, b in SYN.items(): t = t.replace(norm(a), norm(b))
    words = [w for w in t.split() if len(w) > 1 and w not in STOP]
    out = []
    for s in services:
        title = norm(s["title"]); kw = norm(" ".join(s.get("keywords", []))); cat = norm(cats.get(s.get("cat"), ""))
        sc = 0
        for w in words:
            if w in title: sc += 3
            elif w in kw: sc += 2
            elif w in cat: sc += 1
            elif len(w) > 3 and any(w[:-1] in x for x in title.split()): sc += 1
        if t and t in title: sc += 5
        if sc: out.append((sc, s))
    out.sort(key=lambda x: -x[0])
    return [s for _, s in out]

def describe(s, ptxt):
    docs = [f for f, _ in s["fields"] if "اختیاری" not in f]
    lines = [f"✅ {s['title']}", f"💰 هزینه: {ptxt(s)}"]
    if s.get("eta"): lines.append(f"⏱ زمان تقریبی: {s['eta']}")
    lines.append("📋 چیزهایی که لازم است: " + "، ".join(docs))
    if s.get("note"): lines.append("ℹ️ " + s["note"])
    return "\n".join(lines)

def local_answer(q, services, cats, ptxt):
    hits = rank(q, services, cats)
    if not hits:
        return ("متوجه نشدم دنبال کدام خدمت هستید 🤔 لطفاً با یکی دو کلمه بگویید، مثلاً «سوءپیشینه»، «وام ازدواج» یا «پرینت»."
                " یا از منوی خدمات انتخاب کنید."), []
    best = hits[0]
    txt = describe(best, ptxt) + "\n\nبرای ثبت سفارش دکمه‌ی زیر را بزنید."
    if len(hits) > 1: txt += "\nشاید منظورتان یکی از گزینه‌های پایین هم باشد."
    return txt, hits[:4]

def ai_answer(q, cfg, services, cats, ptxt, shop):
    """پاسخ با هوش مصنوعی سازگار با OpenAI. در صورت خطا None برمی‌گرداند."""
    if not requests or not cfg or not cfg.get("key"): return None
    cands = rank(q, services, cats)[:25] or services[:40]
    cat_lines = "\n".join(f"{s['id']} | {s['title']} | {ptxt(s)} | مدارک: {'، '.join(f for f, _ in s['fields'])}"
                          + (f" | {s['note']}" if s.get("note") else "") for s in cands)
    sys = (f"تو دستیار هوشمند ربات {shop} هستی؛ یک کافی‌نت و دفتر خدمات آنلاین در ایران. فقط فارسی، کوتاه، مؤدب و دقیق جواب بده. "
           "فقط از فهرست خدمات زیر قیمت بگو و قیمت نساز. اگر کاری در فهرست نبود بگو از «سایر خدمات» ثبت کنند تا قیمت اعلام شود. "
           "پرداخت فقط کارت‌به‌کارت داخل ربات است. اطلاعات محرمانه مثل رمز کارت یا CVV2 هرگز نخواه. "
           "در پایان، شناسه‌ی حداکثر ۳ خدمت مرتبط را این‌طور بنویس: [[id1,id2]]\n\nفهرست خدمات (شناسه | عنوان | قیمت | مدارک):\n" + cat_lines)
    try:
        r = requests.post(cfg["base"].rstrip("/") + "/chat/completions", timeout=40,
                          headers={"Authorization": "Bearer " + cfg["key"], "Content-Type": "application/json"},
                          json={"model": cfg.get("model", "gpt-4o-mini"), "temperature": 0.3, "max_tokens": 500,
                                "messages": [{"role": "system", "content": sys}, {"role": "user", "content": q}]}).json()
        ans = r["choices"][0]["message"]["content"].strip()
    except Exception as e:
        print("AI:", e); return None
    ids = []
    m = re.search(r"\[\[([^\]]+)\]\]", ans)
    if m:
        ids = [i.strip() for i in m.group(1).split(",")]; ans = ans.replace(m.group(0), "").strip()
    by = {s["id"]: s for s in services}
    return ans, [by[i] for i in ids if i in by][:3]

def answer(q, cfg, services, cats, ptxt, shop):
    r = ai_answer(q, cfg, services, cats, ptxt, shop)
    return r if r else local_answer(q, services, cats, ptxt)

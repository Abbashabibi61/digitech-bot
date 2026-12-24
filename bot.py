"""ربات هوشمند کافی‌نت دیجی‌تک — نسخه ۴ (ویرایش قیمت، گزارش فروش اکسل، دستیار هوشمند) (تلگرام، بله و روبیکا با یک کد)

مسیر مشتری: منو/جستجو ← اطلاعات و مدارک ← فاکتور (با کد تخفیف و اعتبار معرفی) ← رسید کارت‌به‌کارت ←
تأیید مدیر ← (کد پیامکی در صورت نیاز) ← انجام ← تحویل نتیجه ← امتیازدهی.
امکانات ویژه: جستجوی هوشمند خدمت، مبلغ یکتا برای تشخیص سریع واریز، کد تخفیف، باشگاه معرفی دوستان،
یادآوری خودکار پرداخت، پیگیری با کد سفارش، پشتیبانی داخل ربات، امتیازدهی، پنل مدیر (آمار، صف، پیام همگانی)،
ساعت کاری، سؤالات متداول، و پاک‌سازی خودکار مدارک مشتری برای حفظ حریم خصوصی.
اجرا: pip install requests   سپس   python bot.py
"""
import json, sqlite3, time, random, threading, re
from datetime import datetime
import config as C
from platforms import BotAPI, Rubika
try:
    import invoice as INV
except Exception:
    INV = None
import jdate as J, reports as REP, assistant as AI, photo_tools as PT

SETTINGS = "settings.json"
ADMIN_CODE = str(random.randint(100000, 999999))

def load_settings():
    try: st = json.load(open(SETTINGS, encoding="utf-8"))
    except Exception: st = {}
    for k in ("TOKENS", "ADMIN_IDS"):
        if k in st: getattr(C, k).update(st[k])
    for k in ("CARD_NUMBER", "CARD_OWNER", "SUPPORT_TEXT", "SHOP_NAME"):
        if st.get(k): setattr(C, k, st[k])
    return st

def save_settings(st):
    json.dump(st, open(SETTINGS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

def wizard():
    """راه‌اندازی اولیه بدون نیاز به ویرایش فایل: فقط به سؤال‌ها جواب بدهید."""
    st = load_settings()
    if any(C.TOKENS.values()) and "6037-0000" not in C.CARD_NUMBER: return st
    print("\n===== راه‌اندازی ربات " + C.SHOP_NAME + " =====")
    print("هر سؤالی که جوابش را ندارید، فقط Enter بزنید.\n")
    tok = st.setdefault("TOKENS", {})
    for p, fa in (("bale", "بله"), ("rubika", "روبیکا"), ("telegram", "تلگرام")):
        v = input(f"توکن ربات {fa}: ").strip()
        if v: tok[p] = v
    for k, fa in (("CARD_NUMBER", "شماره کارت (۱۶ رقم)"), ("CARD_OWNER", "نام صاحب کارت"), ("SUPPORT_TEXT", "شماره تماس پشتیبانی")):
        v = input(fa + ": ").strip()
        if v: st[k] = ("پشتیبانی: " + v) if k == "SUPPORT_TEXT" else v
    save_settings(st); return load_settings()

SERV = {s["id"]: s for s in C.SERVICES}
DEFAULT_PRICE = {k: v.get("price") for k, v in SERV.items()}
PRICES_FILE = "prices.json"   # قیمت‌هایی که مدیر دستی در ربات تغییر می‌دهد (با به‌روزرسانی پاک نمی‌شود)
def load_prices():
    try: d = json.load(open(PRICES_FILE, encoding="utf-8"))
    except Exception: d = {}
    for k, v in d.items():
        if k in SERV: SERV[k]["price"] = v or None
    return d
def save_price(sid, price):
    d = load_prices()
    if price == "default": d.pop(sid, None); SERV[sid]["price"] = DEFAULT_PRICE.get(sid)
    else: d[sid] = price; SERV[sid]["price"] = price or None
    json.dump(d, open(PRICES_FILE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
load_prices()
def mids(v):
    """همه‌ی شناسه‌های پیام فایل‌های یک فیلد (یک یا چند عکس)."""
    if isinstance(v, dict): return [v["msg"]] + list(v.get("more", []))
    if isinstance(v, list): return list(v)
    return []
def show(v, word="فایل"):
    n = len(mids(v))
    return v if isinstance(v, str) else (f"({n} {word})" if n > 1 else f"({word})")
def lines_of(o, word="فایل"):
    return "\n".join(f"• {k}: {show(v, word)}" for k, v in o["data"].items() if not k.startswith("_"))
def ai_cfg(): return load_settings().get("AI") or {}
def to_int(t):
    d = re.sub(r"\D", "", (t or "").translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")))
    return int(d) if d else None
CATS = dict(getattr(C, "CATEGORIES", []))
FA = {"filling": "در حال تکمیل", "awaiting_payment": "منتظر پرداخت", "awaiting_review": "در حال بررسی رسید",
      "approved": "پرداخت تأیید شد، در حال انجام", "awaiting_quote": "در انتظار تعیین قیمت", "done": "انجام شد ✅", "cancelled": "لغو شده"}
DISCOUNTS = getattr(C, "DISCOUNTS", {})
REF_BONUS = getattr(C, "REFERRAL_BONUS", 0)
WORK = getattr(C, "WORK_HOURS", (0, 24))
FAQ = getattr(C, "FAQ", [])
REMIND_MIN = getattr(C, "REMIND_AFTER_MIN", 30)
EXPIRE_H = getattr(C, "EXPIRE_AFTER_HOURS", 24)
PRIVACY_D = getattr(C, "PRIVACY_DAYS", 7)

lock = threading.Lock()
db = sqlite3.connect("orders.db", check_same_thread=False)
db.executescript("""
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, platform TEXT, user_id TEXT, service TEXT, data TEXT,
  status TEXT, created REAL);
CREATE TABLE IF NOT EXISTS doc_msgs(order_id TEXT, chat TEXT, mid TEXT);
CREATE TABLE IF NOT EXISTS users(platform TEXT, user_id TEXT, chat_id TEXT, joined REAL, ref_by TEXT,
  credit INTEGER DEFAULT 0, ref_paid INTEGER DEFAULT 0, PRIMARY KEY(platform, user_id));
""")
for col, typ in (("amount", "INTEGER"), ("paid_at", "REAL"), ("done_at", "REAL"), ("rating", "INTEGER"),
                 ("reminded", "INTEGER DEFAULT 0"), ("discount", "INTEGER DEFAULT 0"), ("quote", "INTEGER"), ("customer", "TEXT")):
    try: db.execute(f"ALTER TABLE orders ADD COLUMN {col} {typ}")
    except sqlite3.OperationalError: pass
db.commit()

def fmt(n): return f"{int(n):,}".replace(",", "٬")
def ptxt(s): return f'{fmt(s["price"])} تومان' if s.get("price") else "توافقی"
def q(sql, args=(), one=False, commit=False):
    with lock:
        cur = db.execute(sql, args)
        if commit: db.commit(); return None
        return cur.fetchone() if one else cur.fetchall()
def norm(t):
    t = (t or "").replace("ي", "ی").replace("ك", "ک").replace("\u200c", " ")
    return re.sub(r"\s+", " ", t).strip().lower()
def in_work_hours():
    h = datetime.now().hour
    return WORK[0] <= h < WORK[1]

class Shop:
    def __init__(self, api):
        self.api, self.P = api, api.name
        self.admins = {str(a) for a in C.ADMIN_IDS.get(self.P, [])}
        self.sessions, self.waiting_code, self.admin_send = {}, {}, {}
        self.wait_discount, self.wait_support, self.wait_broadcast = set(), set(), set()
        self.last_order, self.pending_fwd, self.wait_quote = {}, {}, {}
        self.wait_ai, self.wait_price, self.wait_tool, self.wait_docs = set(), {}, {}, {}

    # ---------- داده ----------
    def get(self, oid):
        r = q("SELECT id,user_id,service,data,status,platform,amount,discount,quote FROM orders WHERE id=?", (oid,), one=True)
        if not r or r[5] != self.P: return None
        return {"id": r[0], "user": r[1], "service": r[2], "data": json.loads(r[3]), "status": r[4],
                "amount": r[6], "discount": r[7] or 0, "quote": r[8]}
    def save(self, o):
        q("""INSERT INTO orders(id,platform,user_id,service,data,status,created,amount,discount,quote) VALUES(?,?,?,?,?,?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET data=excluded.data, status=excluded.status, amount=excluded.amount,
             discount=excluded.discount, quote=excluded.quote""",
          (o["id"], self.P, str(o["user"]), o["service"], json.dumps(o["data"], ensure_ascii=False), o["status"],
           time.time(), o.get("amount"), o.get("discount", 0), o.get("quote")), commit=True)
    def set_col(self, oid, col, val): q(f"UPDATE orders SET {col}=? WHERE id=?", (val, oid), commit=True)
    def user(self, uid):
        r = q("SELECT credit, ref_by, ref_paid FROM users WHERE platform=? AND user_id=?", (self.P, uid), one=True)
        return {"credit": r[0], "ref_by": r[1], "ref_paid": r[2]} if r else None
    def register(self, uid, chat, ref=None):
        if self.user(uid): return False
        if ref == uid: ref = None
        q("INSERT INTO users(platform,user_id,chat_id,joined,ref_by) VALUES(?,?,?,?,?)",
          (self.P, uid, str(chat), time.time(), ref), commit=True)
        return True
    def send(self, chat, text, buttons=None): self.api.send(chat, text, buttons)
    def to_admins(self, text, buttons=None):
        for a in self.admins: self.send(a, text, buttons)

    # ---------- منوها ----------
    def menu(self, chat):
        b = [[(t, "cat:" + k)] for k, t in CATS.items()] if CATS else \
            [[(f'{s["title"]} — {ptxt(s)}', "svc:" + s["id"])] for s in C.SERVICES]
        b.append([("📦 سفارش‌های من", "my"), ("🎁 معرفی به دوستان", "ref")])
        b.insert(0, [("🤖 دستیار هوشمند (سؤال بپرسید)", "ai")])
        b.append([("📎 ارسال مدارک برای سفارش", "docs")])
        b.append([("💬 پشتیبانی", "support"), ("❓ سؤالات متداول", "faq")])
        hours = "" if in_work_hours() else f"\n🌙 الان خارج از ساعت کاری هستیم ({WORK[0]} تا {WORK[1]})؛ سفارش ثبت می‌شود و اول وقت انجام می‌شود."
        self.send(chat, f"به ربات {C.SHOP_NAME} خوش آمدید 🌹\nهمه‌ی کارهای کافی‌نتی شما، بدون مراجعه حضوری، از همین‌جا انجام می‌شود."
                        f"{hours}\n\n🔎 اسم کار را تایپ کنید (مثلاً «ثنا» یا «وام ازدواج») یا از منو انتخاب کنید:", b)

    def cat_menu(self, chat, cat):
        b = [[(f'{s["title"]} — {ptxt(s)}', "svc:" + s["id"])] for s in C.SERVICES if s.get("cat") == cat]
        if cat == "ai_photo" and PT.OK:
            b = [[(f"🆓 {t}", "tool:" + k)] for k, t in PT.TOOLS.items()] + b
        b.append([("🔙 بازگشت", "home")])
        self.send(chat, f"{CATS.get(cat, '')}\nیکی را انتخاب کنید:", b)

    def search(self, chat, text):
        words = [w for w in norm(text).split() if len(w) > 1]
        scored = []
        for s in C.SERVICES:
            hay = norm(s["title"] + " " + " ".join(s.get("keywords", [])) + " " + CATS.get(s.get("cat"), ""))
            sc = sum(1 for w in words if w in hay)
            if sc: scored.append((sc, s))
        scored.sort(key=lambda x: -x[0])
        if not scored: return False
        b = [[(f'{s["title"]} — {ptxt(s)}', "svc:" + s["id"])] for _, s in scored[:8]]
        b.append([("🔙 منوی اصلی", "home")])
        self.send(chat, "🔎 این خدمات پیدا شد:", b)
        return True

    # ---------- سفارش ----------
    def ask(self, chat, uid):
        s = self.sessions[uid]; o = self.get(s["order"]); svc = SERV[o["service"]]
        if s["step"] < len(svc["fields"]):
            name, kind = svc["fields"][s["step"]]
            prog = f"({s['step'] + 1} از {len(svc['fields'])}) "
            b = [[("⏭ رد شدن", "skip")]] if "اختیاری" in name else []
            self.send(chat, f"{prog}لطفاً «{name}» را بفرستید{' (عکس یا فایل؛ اگر چند صفحه است یکی‌یکی بفرستید 📎)' if kind == 'file' else ''}:", b + [[("❌ لغو", "cancel")]])
            return
        self.sessions.pop(uid, None)
        if not svc.get("price") and not o.get("quote"):
            o["status"] = "awaiting_quote"; self.save(o)
            self.send(chat, f"✅ درخواست {o['id']} ثبت شد. کارشناس ما بررسی می‌کند و قیمت را همین‌جا برایتان می‌فرستد؛ بعد از آن پرداخت انجام می‌شود.")
            lines = lines_of(o)
            for a in self.admins:
                self.send(a, f"💰 درخواست قیمت\nسفارش {o['id']} — {svc['title']}\n{lines}")
                for v in o["data"].values():
                    for m in mids(v): self.track(o["id"], a, self.api.forward(a, o["user"], m))
                self.send(a, f"قیمت سفارش {o['id']} را تعیین کنید (یا /price {o['id']} مبلغ‌به‌تومان)", [[("💰 تعیین قیمت", "quote:" + o["id"])]])
            return
        self.invoice(chat, uid, o)

    def price_for(self, o, uid):
        svc = SERV[o["service"]]; base = o.get("quote") or svc.get("price") or 0
        disc = o.get("discount", 0) or 0
        u = self.user(uid) or {"credit": 0}
        after = max(base - disc, 0)
        credit = min(u["credit"], after)
        return base, disc, credit, after - credit

    def invoice(self, chat, uid, o):
        svc = SERV[o["service"]]
        base, disc, credit, net = self.price_for(o, uid)
        tag = random.randint(1, 99) * 10 if net else 0   # مبلغ یکتا برای تشخیص سریع واریز
        o["amount"] = net + tag; o["status"] = "awaiting_payment"; self.save(o)
        lines = lines_of(o, "فایل دریافت شد")
        money = f"💰 هزینه‌ی خدمت: {fmt(base)} تومان"
        if disc: money += f"\n🎁 تخفیف: {fmt(disc)}- تومان"
        if credit: money += f"\n👥 اعتبار معرفی: {fmt(credit)}- تومان"
        eta = f"\n⏱ زمان تقریبی انجام: {svc['eta']}" if svc.get("eta") else ""
        note = f"\nℹ️ {svc['note']}" if svc.get("note") else ""
        b = [[("🎁 کد تخفیف دارم", "disc:" + o["id"])], [("❌ لغو سفارش", "cancel:" + o["id"])]]
        if o["amount"] == 0:
            self.send(chat, f"🧾 فاکتور سفارش {o['id']}\nخدمت: {svc['title']}\n{lines}\n\n{money}\n✅ مبلغ قابل پرداخت: صفر — سفارش برای بررسی ارسال شد.")
            o["status"] = "awaiting_review"; self.save(o); return self.notify_review(o, None)
        png = self.invoice_png(o, svc, base, disc, credit, tag, paid=False)
        cap = (f"🧾 فاکتور سفارش {o['id']} — {svc['title']}\n✅ مبلغ قابل پرداخت: {fmt(o['amount'])} تومان\n"
               f"💳 {C.CARD_NUMBER}\n👤 {C.CARD_OWNER}\nبعد از واریز، عکس رسید را همین‌جا بفرستید.")
        if png and self.send_photo(chat, png, cap, b): return
        self.send(chat, f"🧾 فاکتور سفارش {o['id']}\nخدمت: {svc['title']}\n{lines}\n\n{money}\n"
                        f"✅ مبلغ قابل پرداخت: {fmt(o['amount'])} تومان{eta}{note}\n\n"
                        f"لطفاً دقیقاً همین مبلغ را به کارت زیر واریز کنید (رقم‌های آخر برای شناسایی سریع پرداخت شماست):\n"
                        f"💳 {C.CARD_NUMBER}\n👤 به نام: {C.CARD_OWNER}\n\n"
                        "سپس عکس رسید را همین‌جا بفرستید. سفارش فقط پس از تأیید پرداخت ثبت نهایی می‌شود.", b)

    def send_photo(self, chat, png, caption, buttons=None):
        f = getattr(self.api, "send_photo", None)
        try: return bool(f and f(chat, png, caption, buttons))
        except Exception as e: print(self.P, "photo", e); return False

    def invoice_png(self, o, svc, base, disc, credit, tag, paid=False):
        if not INV or not getattr(INV, "OK", False): return None
        try:
            fields = [(k, v) for k, v in o["data"].items() if isinstance(v, str) and v != "—" and not k.startswith("_")][:5]
            rows = [("هزینه‌ی خدمت", base, "+")]
            if disc: rows.append(("تخفیف", disc, "-"))
            if credit: rows.append(("اعتبار معرفی دوستان", credit, "-"))
            if tag: rows.append(("کد شناسایی پرداخت", tag, "+"))
            return INV.render(C.SHOP_NAME, o["id"], svc["title"], fields, rows, o["amount"] or 0, C.CARD_NUMBER, C.CARD_OWNER,
                              paid, svc.get("note"), C.SUPPORT_TEXT)
        except Exception as e: print(self.P, "invoice img", e); return None

    def pending(self, uid):
        r = q("SELECT id FROM orders WHERE platform=? AND user_id=? AND status='awaiting_payment' ORDER BY created DESC LIMIT 1",
              (self.P, str(uid)), one=True)
        return r[0] if r else None

    def track(self, oid, chat, mid):
        if mid: q("INSERT INTO doc_msgs VALUES(?,?,?)", (oid, str(chat), str(mid)), commit=True)

    def wipe_docs(self, oid, notify=True):
        """حذف عکس مدارک مشتری از چت مشتری و چت مدیر + پاک کردن اطلاعات شخصی سفارش."""
        o = self.get(oid)
        if not o: return 0
        n = 0; dele = getattr(self.api, "delete", None)
        for v in o["data"].values():
            for m in mids(v):
                if dele and dele(o["user"], m): n += 1
        for c, m in q("SELECT chat, mid FROM doc_msgs WHERE order_id=?", (oid,)):
            if dele and dele(c, m): n += 1
        q("DELETE FROM doc_msgs WHERE order_id=?", (oid,), commit=True)
        q("UPDATE orders SET data='{}' WHERE id=?", (oid,), commit=True)
        had = any(mids(v) for v in o["data"].values())
        if notify and had:
            self.send(o["user"], f"🔒 برای حفظ حریم خصوصی شما، عکس مدارک و اطلاعات شخصی سفارش {oid} از ربات و سیستم ما حذف شد.")
        return n

    def notify_review(self, o, receipt_msg):
        svc = SERV[o["service"]]
        lines = lines_of(o)
        for a in self.admins:
            self.send(a, f"🔔 رسید جدید\nسفارش {o['id']} — {svc['title']}\n💰 مبلغ مورد انتظار: {fmt(o['amount'] or 0)} تومان\n{lines}")
            for v in o["data"].values():
                for m in mids(v): self.track(o["id"], a, self.api.forward(a, o["user"], m))
            if receipt_msg: self.api.forward(a, o["user"], receipt_msg)
            self.send(a, f"رسید سفارش {o['id']} را با مبلغ {fmt(o['amount'] or 0)} تومان مقایسه کنید.\n(/ok {o['id']}  یا  /no {o['id']})",
                      [[("✅ تأیید پرداخت", "ok:" + o["id"]), ("⛔ رد", "no:" + o["id"])]])

    def status_text(self, oid, uid):
        o = self.get(oid)
        if not o or o["user"] != uid: return "سفارشی با این کد برای شما پیدا نشد."
        return f"📦 سفارش {oid}\nخدمت: {SERV[o['service']]['title']}\nوضعیت: {FA.get(o['status'], o['status'])}"

    # ---------- رویداد پیام ----------
    def on_msg(self, chat, uid, text, has_file, mid):
        uid = str(uid); text = (text or "").strip()
        if text.startswith("/start"):
            parts = text.split()
            ref = parts[1][4:] if len(parts) > 1 and parts[1].startswith("ref_") else None
            self.register(uid, chat, ref)
            self.sessions.pop(uid, None); self.waiting_code.pop(uid, None)
            self.wait_discount.discard(uid); self.wait_support.discard(uid)
            return self.menu(chat)
        self.register(uid, chat)
        if text == "/help": return self.on_btn(chat, uid, "faq")
        if text == "/myid": return self.send(chat, f"آیدی شما در {self.P}: {chat}")
        if text.startswith("/setadmin") and text.split()[-1] == ADMIN_CODE:
            self.admins.add(uid)
            st = load_settings(); st.setdefault("ADMIN_IDS", {}).setdefault(self.P, [])
            if uid not in map(str, st["ADMIN_IDS"][self.P]): st["ADMIN_IDS"][self.P].append(uid)
            save_settings(st)
            return self.send(chat, "✅ شما مدیر این ربات شدید. برای پنل مدیریت /panel را بفرستید.")
        if uid in self.admins and self.admin_msg(chat, uid, text, has_file, mid): return
        if uid in self.waiting_code and text:
            oid = self.waiting_code.pop(uid)
            self.to_admins(f"🔑 کد ارسالی مشتری برای سفارش {oid}:\n{text}")
            return self.send(chat, "کد دریافت شد ✅ کار شما در حال انجام است.")
        if uid in self.wait_support:
            self.wait_support.discard(uid)
            self.to_admins(f"💬 پیام پشتیبانی از کاربر {uid}:\n{text or '(فایل)'}\n\nپاسخ: /reply {uid} متن پاسخ")
            if has_file:
                for a in self.admins: self.api.forward(a, chat, mid)
            return self.send(chat, "پیام شما به پشتیبانی رسید ✅ پاسخ همین‌جا برایتان می‌آید.")
        if uid in self.wait_docs and has_file and uid not in self.sessions:
            oid = self.wait_docs[uid]; o = self.get(oid)
            if o:
                o["data"].setdefault("_extra", []).append(mid); self.save(o)
                for a in self.admins:
                    self.send(a, f"📎 مدرک جدید از مشتری برای سفارش {oid} — {SERV[o['service']]['title']}" + (f"\nتوضیح: {text}" if text else ""))
                    self.track(oid, a, self.api.forward(a, chat, mid))
            return self.send(chat, f"📥 دریافت شد ({len(o['data']['_extra']) if o else 0}). مدرک بعدی را بفرستید یا «✅ تمام» را بزنید.", [[("✅ تمام", "docsend")]])
        if uid in self.wait_tool and has_file and uid not in self.sessions:
            tool = self.wait_tool.pop(uid)
            self.send(chat, "⏳ در حال آماده‌سازی…")
            data = getattr(self.api, "download", lambda *a: None)(chat, mid)
            r = PT.run(tool, data) if data else None
            if not r: return self.send(chat, "⚠️ نشد عکس را پردازش کنم. دوباره بفرستید یا از خدمات ادیت عکس سفارش بدهید.", [[("🎨 خدمات ادیت عکس", "cat:ai_photo")]])
            out, name, info = r
            ok = getattr(self.api, "send_document", lambda *a: False)(chat, out, name, f"✅ آماده شد — {info}\n{C.SHOP_NAME}")
            return self.send(chat, ("" if ok else "⚠️ ارسال فایل ممکن نشد.\n") + "ادیت حرفه‌ای‌تر (پس‌زمینه، روتوش، لباس رسمی) هم داریم 👇",
                             [[("🎨 خدمات ادیت عکس", "cat:ai_photo")], [("🔙 منوی اصلی", "home")]])
        if uid in self.wait_ai and text and not text.startswith("/") and uid not in self.sessions:
            return self.assist(chat, text)
        if uid in self.wait_discount and text:
            self.wait_discount.discard(uid)
            return self.apply_discount(chat, uid, text)
        if uid in self.sessions:
            s = self.sessions[uid]; o = self.get(s["order"]); name, kind = SERV[o["service"]]["fields"][s["step"]]
            if kind == "file" and not has_file:
                if isinstance(o["data"].get(name), dict): return self.send(chat, "برای ادامه دکمه‌ی «✅ ادامه» را بزنید، یا عکس دیگری بفرستید.", [[("✅ ادامه", "next")]])
                return self.send(chat, "لطفاً عکس یا فایل بفرستید (📎 از دکمه‌ی سنجاق پایین صفحه).")
            if kind == "text" and not text: return self.send(chat, "لطفاً به صورت متن بفرستید.")
            if kind == "file":
                cur = o["data"].get(name)
                if isinstance(cur, dict): cur.setdefault("more", []).append(mid)
                else: o["data"][name] = {"msg": mid, "more": []}
                self.save(o)
                n = len(mids(o["data"][name]))
                return self.send(chat, f"✅ {n} عکس/فایل برای «{name}» دریافت شد.\nاگر صفحه یا مدرک دیگری دارید همین حالا بفرستید؛ وگرنه «ادامه» را بزنید.",
                                 [[("✅ ادامه", "next")], [("❌ لغو", "cancel")]])
            o["data"][name] = text
            self.save(o); s["step"] += 1; return self.ask(chat, uid)
        oid = self.pending(uid)
        if oid and has_file:
            o = self.get(oid); o["status"] = "awaiting_review"; self.save(o); self.set_col(oid, "paid_at", time.time())
            extra = "" if in_work_hours() else f"\n🌙 الان خارج از ساعت کاری است؛ اول وقت ({WORK[0]}) بررسی می‌شود."
            self.send(chat, f"✅ رسید سفارش {oid} دریافت شد و در حال بررسی است. نتیجه همین‌جا اطلاع داده می‌شود.{extra}")
            return self.notify_review(o, mid)
        m = re.search(r"DT\d{6}", text.upper())
        if m: return self.send(chat, self.status_text(m.group(0), uid))
        if oid and not text: return self.send(chat, f"سفارش {oid} منتظر پرداخت است. لطفاً عکس رسید را بفرستید.")
        if text and self.search(chat, text): return
        if text and len(text) > 2 and not oid: return self.assist(chat, text)
        if oid: return self.send(chat, f"سفارش {oid} منتظر پرداخت است. لطفاً عکس رسید کارت‌به‌کارت را بفرستید.")
        self.menu(chat)

    def assist(self, chat, text):
        ans, svcs = AI.answer(text, ai_cfg(), C.SERVICES, CATS, ptxt, C.SHOP_NAME)
        b = [[(f"📝 ثبت سفارش: {s['title']}", "svc:" + s["id"])] for s in svcs]
        b.append([("🔙 منوی اصلی", "home")])
        self.send(chat, "🤖 " + ans + "\n\n(سؤال دیگری دارید؟ همین‌جا بنویسید.)", b)

    def apply_discount(self, chat, uid, code):
        oid = self.pending(uid)
        if not oid: return self.send(chat, "سفارش منتظر پرداختی ندارید.")
        o = self.get(oid); pct = DISCOUNTS.get(code.strip().upper())
        if not pct: return self.send(chat, "❌ کد تخفیف معتبر نیست.", [[("🔁 دوباره", "disc:" + oid), ("ادامه بدون کد", "my")]])
        o["discount"] = (o.get("quote") or SERV[o["service"]].get("price") or 0) * pct // 100
        self.send(chat, f"🎉 کد تخفیف {pct}٪ اعمال شد.")
        self.invoice(chat, uid, o)

    # ---------- رویداد دکمه ----------
    def on_btn(self, chat, uid, d):
        uid = str(uid); self.register(uid, chat)
        if d == "home": self.wait_ai.discard(uid); self.wait_tool.pop(uid, None); self.wait_docs.pop(uid, None); return self.menu(chat)
        if d.startswith("tool:") and d[5:] in PT.TOOLS:
            self.wait_tool[uid] = d[5:]
            return self.send(chat, f"{PT.TOOLS[d[5:]]}\nعکس را بفرستید (بهتر است به صورت «فایل» بفرستید تا کیفیت کم نشود). رایگان و فوری ⚡",
                             [[("🔙 منوی اصلی", "home")]])
        if d == "ai":
            self.wait_ai.add(uid)
            return self.send(chat, "🤖 دستیار هوشمند دیجی‌تک\nسؤالتان را بنویسید؛ مثلاً «برای وام ازدواج چه مدارکی لازم است؟» یا «سوءپیشینه چقدر می‌شود؟»",
                             [[("🔙 منوی اصلی", "home")]])
        if d.startswith("cat:"): return self.cat_menu(chat, d[4:])
        if d.startswith("svc:") and d[4:] in SERV:
            o = {"id": "DT" + str(random.randint(100000, 999999)), "user": uid, "service": d[4:], "data": {}, "status": "filling"}
            self.save(o); self.sessions[uid] = {"order": o["id"], "step": 0}
            svc = SERV[o["service"]]
            self.send(chat, f"📝 سفارش {o['id']} — {svc['title']}\nهزینه: {ptxt(svc)}"
                            + (f"\n⏱ زمان تقریبی: {svc['eta']}" if svc.get("eta") else ""))
            return self.ask(chat, uid)
        if d.startswith("cancel"):
            oid = d.split(":")[1] if ":" in d else self.sessions.get(uid, {}).get("order")
            self.sessions.pop(uid, None)
            o = self.get(oid) if oid else None
            if o and o["user"] == uid and o["status"] in ("filling", "awaiting_payment"): o["status"] = "cancelled"; self.save(o)
            self.send(chat, "سفارش لغو شد."); return self.menu(chat)
        if d == "next" and uid in self.sessions:
            self.sessions[uid]["step"] += 1; return self.ask(chat, uid)
        if d == "docs":
            rows = q("SELECT id, service FROM orders WHERE platform=? AND user_id=? AND status IN ('awaiting_payment','awaiting_review','approved','awaiting_quote') ORDER BY created DESC LIMIT 6", (self.P, uid))
            if not rows: return self.send(chat, "سفارش فعالی ندارید. اول از منو خدمت را انتخاب کنید؛ در مراحل سفارش، مدارک خواسته می‌شود.", [[("🔙 منوی اصلی", "home")]])
            return self.send(chat, "📎 مدارک را برای کدام سفارش می‌فرستید؟",
                             [[(f"{r[0]} — {SERV.get(r[1], {}).get('title', r[1])}", "docs:" + r[0])] for r in rows] + [[("🔙 منوی اصلی", "home")]])
        if d.startswith("docs:"):
            o = self.get(d[5:])
            if not o or o["user"] != uid: return
            self.wait_docs[uid] = o["id"]
            return self.send(chat, f"📎 عکس یا فایل مدارک سفارش {o['id']} را بفرستید (می‌توانید چند تا پشت سر هم بفرستید). در پایان «✅ تمام» را بزنید.",
                             [[("✅ تمام", "docsend")]])
        if d == "docsend":
            oid = self.wait_docs.pop(uid, None)
            return self.send(chat, f"✅ مدارک سفارش {oid} به کارشناس رسید." if oid else "باشه.", [[("🔙 منوی اصلی", "home")]])
        if d == "skip" and uid in self.sessions:
            s = self.sessions[uid]; o = self.get(s["order"]); name = SERV[o["service"]]["fields"][s["step"]][0]
            o["data"][name] = "—"; self.save(o); s["step"] += 1; return self.ask(chat, uid)
        if d.startswith("disc:"):
            self.wait_discount.add(uid); return self.send(chat, "کد تخفیف را بفرستید:")
        if d == "my":
            rows = q("SELECT id,service,status FROM orders WHERE platform=? AND user_id=? AND status!='filling' ORDER BY created DESC LIMIT 10",
                     (self.P, uid))
            return self.send(chat, "\n".join(f"{r[0]} — {SERV.get(r[1], {}).get('title', r[1])} — {FA.get(r[2], r[2])}" for r in rows)
                             or "هنوز سفارشی ندارید.")
        if d == "ref":
            u = self.user(uid) or {"credit": 0}
            link = getattr(C, "BOT_LINKS", {}).get(self.P, "")
            lk = f"\n\n🔗 لینک اختصاصی شما:\n{link}?start=ref_{uid}" if link and self.P != "rubika" else f"\n\nکد معرف شما: ref_{uid}"
            return self.send(chat, f"🎁 باشگاه دوستان {C.SHOP_NAME}\nهر دوستی که با لینک شما بیاید و اولین سفارشش انجام شود، "
                                   f"{fmt(REF_BONUS)} تومان اعتبار برای سفارش بعدی شما ثبت می‌شود.\n💰 اعتبار فعلی شما: {fmt(u['credit'])} تومان{lk}")
        if d == "support":
            self.wait_support.add(uid)
            return self.send(chat, f"💬 سؤال یا مشکل خود را بنویسید تا مستقیم به پشتیبانی برسد.\n{C.SUPPORT_TEXT}", [[("🔙 منوی اصلی", "home")]])
        if d == "faq":
            return self.send(chat, "❓ سؤالات متداول\n\n" + "\n\n".join(f"🔹 {a}\n{b}" for a, b in FAQ), [[("🔙 منوی اصلی", "home")]])
        if d.startswith("rate:"):
            _, oid, n = d.split(":")
            o = self.get(oid)
            if o and o["user"] == uid:
                self.set_col(oid, "rating", int(n))
                self.send(chat, "سپاس از امتیاز شما 🌹" + ("" if int(n) >= 4 else "\nحتماً بررسی می‌کنیم تا بهتر شویم."))
                self.to_admins(f"{'⭐' * int(n)} امتیاز سفارش {oid}")
            return
        if uid in self.admins:
            if d.startswith("adm:"): return self.admin_panel(chat, uid, d[4:])
            if d.startswith("pcat:"): return self.price_cat(chat, d[5:])
            if d.startswith("pedit:") and d[6:] in SERV:
                sid = d[6:]; self.wait_price[uid] = sid; s = SERV[sid]
                dp = DEFAULT_PRICE.get(sid)
                return self.send(chat, f"✏️ {s['title']}\nقیمت فعلی: {ptxt(s)}\nقیمت تعرفه: {fmt(dp) + ' تومان' if dp else 'توافقی'}\n\n"
                                       "قیمت جدید را به تومان بفرستید (فقط عدد). عدد ۰ یعنی «توافقی».",
                                 [[("↩️ برگشت به قیمت تعرفه", "pdef:" + sid)], [("🔙 لغو", "adm:prices")]])
            if d.startswith("pdef:") and d[5:] in SERV:
                self.wait_price.pop(uid, None); save_price(d[5:], "default")
                return self.send(chat, f"✅ قیمت «{SERV[d[5:]]['title']}» به تعرفه برگشت: {ptxt(SERV[d[5:]])}", [[("✏️ ادامه ویرایش", "adm:prices")]])
            if d.startswith("rep:"): return self.report(chat, d[4:])
            if ":" in d: self.admin_action(chat, *d.split(":", 1))

    # ---------- مدیر ----------
    def admin_msg(self, chat, uid, text, has_file, mid):
        parts = text.split()
        cmd = parts[0] if parts else ""
        if cmd in ("/panel", "/admin"): self.admin_panel(chat, uid, "home"); return True
        if cmd == "/stats": self.admin_panel(chat, uid, "stats"); return True
        if cmd == "/pending": self.admin_panel(chat, uid, "pending"); return True
        if cmd in ("/ok", "/no", "/done", "/code", "/wipe") and len(parts) > 1:
            self.admin_action(chat, cmd[1:], parts[1]); return True
        if cmd == "/send" and len(parts) > 1:
            self.admin_send[uid] = parts[1]; self.send(chat, "فایل یا متن نتیجه را بفرستید."); return True
        if uid in self.wait_price and text and not text.startswith("/"):
            n = to_int(text)
            if n is None: self.send(chat, "فقط عدد بفرستید (به تومان). ۰ یعنی توافقی."); return True
            sid = self.wait_price.pop(uid); save_price(sid, n)
            s = SERV[sid]
            self.send(chat, f"✅ قیمت «{s['title']}» شد: {ptxt(s)}", [[("✏️ ادامه ویرایش", "pcat:" + s["cat"])], [("🔙 پنل مدیریت", "adm:home")]])
            return True
        if cmd == "/setprice" and len(parts) > 2 and parts[1] in SERV and to_int(parts[2]) is not None:
            save_price(parts[1], to_int(parts[2])); self.send(chat, f"✅ {SERV[parts[1]]['title']}: {ptxt(SERV[parts[1]])}"); return True
        if cmd == "/report":
            self.report(chat, parts[1] if len(parts) > 1 else "day"); return True
        if cmd == "/setai":
            st = load_settings()
            if len(parts) > 1 and parts[1] == "off": st.pop("AI", None); save_settings(st); self.send(chat, "دستیار به موتور داخلی برگشت."); return True
            if len(parts) < 4: self.send(chat, "فرمت: /setai آدرس_API مدل کلید"); return True
            st["AI"] = {"base": parts[1], "model": parts[2], "key": parts[3]}; save_settings(st)
            r = AI.ai_answer("سلام، سوءپیشینه چقدر است؟", st["AI"], C.SERVICES, CATS, ptxt, C.SHOP_NAME)
            self.send(chat, "✅ هوش مصنوعی وصل شد و جواب داد." if r else "⚠️ ذخیره شد ولی سرویس جواب نداد؛ آدرس/مدل/کلید را بررسی کنید. تا آن موقع موتور داخلی جواب می‌دهد.")
            return True
        if cmd == "/price" and len(parts) > 2:
            self.set_quote(chat, parts[1], parts[2]); return True
        if uid in self.wait_quote and text:
            self.set_quote(chat, self.wait_quote.pop(uid), text); return True
        if cmd == "/reply" and len(parts) > 2:
            self.send(parts[1], f"💬 پاسخ پشتیبانی {C.SHOP_NAME}:\n{' '.join(parts[2:])}"); self.send(chat, "پاسخ ارسال شد."); return True
        if cmd == "/broadcast" and len(parts) > 1:
            self.broadcast(chat, text.split(None, 1)[1]); return True
        if uid in self.wait_broadcast and text:
            self.wait_broadcast.discard(uid); self.broadcast(chat, text); return True
        if uid in self.admin_send:
            o = self.get(self.admin_send.pop(uid))
            if o:
                self.api.forward(o["user"], chat, mid)
                self.send(o["user"], f"📎 نتیجه سفارش {o['id']} از طرف {C.SHOP_NAME} برای شما ارسال شد.")
                self.send(chat, f"✅ برای مشتری سفارش {o['id']} ارسال شد.")
            return True
        if (has_file or text) and not text.startswith("/") and self.last_order.get(str(chat)):
            oid = self.last_order[str(chat)]
            self.pending_fwd[str(chat)] = (chat, mid)
            self.send(chat, f"این را برای مشتری سفارش {oid} بفرستم؟", [[("✅ بله، بفرست", "fwd:" + oid)]])
            return True
        return False

    def set_quote(self, chat, oid, amount):
        o = self.get(oid)
        digits = re.sub(r"\D", "", (amount or "").translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")))
        if not o or not digits: return self.send(chat, "سفارش یا مبلغ نامعتبر است. مثال: /price DT123456 250000")
        o["quote"] = int(digits); self.save(o)
        self.send(chat, f"✅ قیمت {fmt(o['quote'])} تومان برای سفارش {oid} ثبت و فاکتور برای مشتری ارسال شد.")
        r = q("SELECT chat_id FROM users WHERE platform=? AND user_id=?", (self.P, o["user"]), one=True)
        self.invoice(r[0] if r else o["user"], o["user"], o)

    def broadcast(self, chat, text):
        rows = q("SELECT chat_id FROM users WHERE platform=?", (self.P,))
        n = 0
        for (c,) in rows:
            if str(c) in self.admins: continue
            self.send(c, f"📣 {C.SHOP_NAME}\n{text}"); n += 1; time.sleep(0.05)
        self.send(chat, f"پیام برای {n} نفر ارسال شد.")

    def admin_panel(self, chat, uid, page):
        b = [[("📊 آمار", "adm:stats"), ("🕒 صف کارها", "adm:pending")],
             [("📈 گزارش فروش و اکسل", "adm:report"), ("✏️ ویرایش قیمت‌ها", "adm:prices")],
             [("🤖 تنظیم دستیار هوشمند", "adm:ai"), ("📣 پیام همگانی", "adm:bc")]]
        if page == "home": return self.send(chat, f"🛠 پنل مدیریت {C.SHOP_NAME} ({self.P})", b)
        if page == "stats":
            day = time.time() - 86400; month = time.time() - 30 * 86400
            def agg(since):
                r = q("SELECT COUNT(*), COALESCE(SUM(amount),0) FROM orders WHERE platform=? AND status IN ('approved','done') AND COALESCE(paid_at,created)>=?",
                      (self.P, since), one=True)
                return r
            d1, m1 = agg(day), agg(month)
            users = q("SELECT COUNT(*) FROM users WHERE platform=?", (self.P,), one=True)[0]
            rt = q("SELECT AVG(rating), COUNT(rating) FROM orders WHERE platform=? AND rating IS NOT NULL", (self.P,), one=True)
            top = q("SELECT service, COUNT(*) c FROM orders WHERE platform=? AND status IN ('approved','done') GROUP BY service ORDER BY c DESC LIMIT 3", (self.P,))
            tops = "\n".join(f"  • {SERV.get(s, {}).get('title', s)}: {c}" for s, c in top) or "  —"
            return self.send(chat, f"📊 آمار {self.P}\n\n۲۴ ساعت اخیر: {d1[0]} سفارش — {fmt(d1[1])} تومان\n"
                                   f"۳۰ روز اخیر: {m1[0]} سفارش — {fmt(m1[1])} تومان\n👥 کاربران: {users}\n"
                                   f"⭐ میانگین امتیاز: {round(rt[0], 1) if rt[0] else '—'} ({rt[1]} رأی)\n🔥 پرطرفدارها:\n{tops}", b)
        if page == "pending":
            rows = q("SELECT id, service, status, amount FROM orders WHERE platform=? AND status IN ('awaiting_quote','awaiting_review','approved') ORDER BY created", (self.P,))
            if not rows: return self.send(chat, "صف خالی است ✅", b)
            for oid, s, st, amt in rows[:15]:
                bb = [[("💰 تعیین قیمت", "quote:" + oid)]] if st == "awaiting_quote" else \
                     [[("✅ تأیید", "ok:" + oid), ("⛔ رد", "no:" + oid)]] if st == "awaiting_review" else \
                     [[("🔑 کد", "code:" + oid), ("📤 نتیجه", "send:" + oid), ("📬 انجام شد", "done:" + oid)]]
                self.send(chat, f"{oid} — {SERV.get(s, {}).get('title', s)}\n{FA[st]} — {fmt(amt or 0)} تومان", bb)
            return
        if page == "bc":
            self.wait_broadcast.add(uid); return self.send(chat, "متن پیام همگانی را بفرستید:")
        if page == "prices":
            bb = [[("✏️ " + t, "pcat:" + k)] for k, t in CATS.items()] + [[("🔙 پنل مدیریت", "adm:home")]]
            n = len(load_prices())
            return self.send(chat, f"✏️ ویرایش قیمت‌ها\nدسته را انتخاب کنید، بعد روی خدمت بزنید و قیمت جدید را بفرستید.\n"
                                   f"({n} قیمت دستی تغییر کرده) — یا مستقیم: /setprice شناسه مبلغ", bb)
        if page == "report":
            return self.send(chat, "📈 گزارش فروش (همه‌ی پیام‌رسان‌ها) — با فایل اکسل:",
                             [[("📅 امروز", "rep:day"), ("🗓 این ماه", "rep:month")],
                              [("🗓 ماه قبل", "rep:pmonth"), ("📆 امسال", "rep:year")], [("🔙 پنل مدیریت", "adm:home")]])
        if page == "ai":
            c = ai_cfg()
            st = f"وصل است ✅ ({c.get('model')})" if c.get("key") else "موتور داخلی (بدون نیاز به اینترنت خارجی و کلید) ✅"
            return self.send(chat, f"🤖 دستیار هوشمند: {st}\n\nدستیار از فهرست خدمات و قیمت‌های خودتان جواب می‌دهد: قیمت، مدارک لازم، زمان و دکمه‌ی ثبت سفارش.\n\n"
                                   "برای جواب‌های هوشمندتر می‌توانید یک سرویس هوش مصنوعی سازگار با OpenAI وصل کنید:\n"
                                   "/setai آدرس_API مدل کلید\nمثال: /setai https://api.example.ir/v1 gpt-4o-mini sk-xxxx\n"
                                   "برای قطع: /setai off", b)

    def price_cat(self, chat, cat):
        bb = [[(f"✏️ {s['title']} — {ptxt(s)}", "pedit:" + s["id"])] for s in C.SERVICES if s.get("cat") == cat]
        bb.append([("🔙 دسته‌ها", "adm:prices")])
        self.send(chat, f"{CATS.get(cat, '')}\nروی خدمتی که می‌خواهید قیمتش را عوض کنید بزنید:", bb)

    def report(self, chat, kind):
        try: rep = REP.build(q, kind, SERV, CATS)
        except ValueError: return
        self.send(chat, REP.text(rep, fmt))
        data, name = REP.excel(rep, SERV, C.SHOP_NAME)
        f = getattr(self.api, "send_document", None)
        ok = False
        try: ok = bool(f and f(chat, data, name, f"📎 فایل اکسل گزارش {rep['title']}"))
        except Exception as e: print(self.P, "doc", e)
        if not ok: self.send(chat, "⚠️ ارسال فایل اکسل ممکن نشد؛ دوباره امتحان کنید.")

    def admin_action(self, chat, act, oid):
        o = self.get(oid)
        if not o: return self.send(chat, "سفارش پیدا نشد.")
        self.last_order[str(chat)] = oid
        if act == "quote" and o["status"] == "awaiting_quote":
            self.wait_quote[str(chat)] = oid
            return self.send(chat, f"مبلغ سفارش {oid} را به تومان بفرستید (فقط عدد):")
        if act == "send":
            self.admin_send[str(chat)] = oid
            return self.send(chat, f"📤 فایل، عکس یا متن نتیجه‌ی سفارش {oid} را بفرستید تا برای مشتری برود.")
        if act == "fwd":
            p = self.pending_fwd.pop(str(chat), None)
            if not p: return self.send(chat, "پیامی برای ارسال پیدا نشد.")
            self.api.forward(o["user"], p[0], p[1])
            self.send(o["user"], f"📎 نتیجه سفارش {oid} از طرف {C.SHOP_NAME} برای شما ارسال شد.")
            return self.send(chat, f"✅ برای مشتری سفارش {oid} ارسال شد.")
        if act == "wipe":
            n = self.wipe_docs(oid); return self.send(chat, f"🔒 مدارک و اطلاعات شخصی سفارش {oid} حذف شد ({n} پیام).")
        if act == "ok" and o["status"] == "awaiting_review":
            o["status"] = "approved"; self.save(o)
            u = self.user(o["user"]) or {"credit": 0}
            _, _, credit, _ = self.price_for(o, o["user"])
            if credit: q("UPDATE users SET credit=credit-? WHERE platform=? AND user_id=?", (credit, self.P, o["user"]), commit=True)
            eta = SERV[o["service"]].get("eta")
            svc = SERV[o["service"]]
            cname = next((v for k, v in o["data"].items() if isinstance(v, str) and "نام" in k), "")
            if cname: self.set_col(oid, "customer", cname[:60])
            base = o.get("quote") or svc.get("price") or 0; disc = o.get("discount") or 0
            diff = (o["amount"] or 0) - max(base - disc, 0)
            png = self.invoice_png(o, svc, base, disc, -diff if diff < 0 else 0, diff if diff > 0 else 0, paid=True)
            if png: self.send_photo(o["user"], png, f"🧾 رسید پرداخت سفارش {oid} — {C.SHOP_NAME}")
            self.send(o["user"], f"🎉 پرداخت سفارش {oid} تأیید شد و سفارش شما ثبت نهایی شد. کار شما در حال انجام است."
                                 + (f"\n⏱ زمان تقریبی: {eta}" if eta else "") + f"\n{C.SUPPORT_TEXT}")
            self.send(chat, f"سفارش {oid} تأیید شد.", [[("🔑 درخواست کد از مشتری", "code:" + oid)], [("📤 ارسال نتیجه به مشتری", "send:" + oid)],
                       [("📬 کار انجام شد", "done:" + oid)]])
        elif act == "no" and o["status"] == "awaiting_review":
            o["status"] = "awaiting_payment"; self.save(o)
            self.send(o["user"], f"⛔ رسید سفارش {oid} تأیید نشد. لطفاً رسید صحیح با مبلغ {fmt(o['amount'] or 0)} تومان را بفرستید.\n{C.SUPPORT_TEXT}")
            self.send(chat, f"رسید {oid} رد شد.")
        elif act == "code" and o["status"] == "approved":
            self.waiting_code[o["user"]] = oid
            self.send(o["user"], f"🔑 برای ادامه‌ی سفارش {oid}، یک کد تأیید به گوشی شما پیامک شده. لطفاً کد را همین‌جا بفرستید.")
            self.send(chat, f"از مشتری {oid} کد خواسته شد؛ به محض ارسال برایتان می‌آید.")
        elif act == "done" and o["status"] == "approved":
            o["status"] = "done"; self.save(o); self.set_col(oid, "done_at", time.time())
            self.send(o["user"], f"✅ سفارش {oid} انجام شد. از اعتماد شما به {C.SHOP_NAME} سپاسگزاریم 🌹\nبه کار ما چه امتیازی می‌دهید؟",
                      [[("⭐⭐⭐⭐⭐", f"rate:{oid}:5")], [("⭐⭐⭐⭐", f"rate:{oid}:4"), ("⭐⭐⭐", f"rate:{oid}:3")],
                       [("⭐⭐", f"rate:{oid}:2"), ("⭐", f"rate:{oid}:1")]])
            self.reward_referrer(o["user"])
            msg = f"سفارش {oid} بسته شد."
            if getattr(C, "DELETE_DOCS_ON_DONE", True):
                n = self.wipe_docs(oid); msg += f"\n🔒 مدارک مشتری حذف شد ({n} پیام)."
            self.send(chat, msg, [[("📤 ارسال نتیجه به مشتری", "send:" + oid)]])
        else:
            self.send(chat, "این عملیات برای وضعیت فعلی سفارش ممکن نیست.")

    def reward_referrer(self, uid):
        u = self.user(uid)
        if not u or not u["ref_by"] or u["ref_paid"] or not REF_BONUS: return
        if not self.user(u["ref_by"]): return
        q("UPDATE users SET credit=credit+? WHERE platform=? AND user_id=?", (REF_BONUS, self.P, u["ref_by"]), commit=True)
        q("UPDATE users SET ref_paid=1 WHERE platform=? AND user_id=?", (self.P, uid), commit=True)
        r = q("SELECT chat_id FROM users WHERE platform=? AND user_id=?", (self.P, u["ref_by"]), one=True)
        if r: self.send(r[0], f"🎁 دوستی که معرفی کرده بودید اولین سفارشش را انجام داد؛ {fmt(REF_BONUS)} تومان اعتبار گرفتید!")

    # ---------- کارهای زمان‌بندی‌شده ----------
    def housekeeping(self):
        while True:
            try:
                now = time.time()
                for oid, user, amt in q("SELECT id,user_id,amount FROM orders WHERE platform=? AND status='awaiting_payment' AND reminded=0 AND created<?",
                                        (self.P, now - REMIND_MIN * 60)):
                    self.send(user, f"⏰ یادآوری: سفارش {oid} منتظر پرداخت {fmt(amt or 0)} تومان است. بعد از واریز، عکس رسید را بفرستید.",
                              [[("❌ لغو سفارش", "cancel:" + oid)]])
                    self.set_col(oid, "reminded", 1)
                for oid, user in q("SELECT id,user_id FROM orders WHERE platform=? AND status IN ('awaiting_payment','filling') AND created<?",
                                   (self.P, now - EXPIRE_H * 3600)):
                    self.set_col(oid, "status", "cancelled")
                # حریم خصوصی: پاک کردن اطلاعات و مدارک سفارش‌های تمام‌شده
                for (oid,) in q("SELECT id FROM orders WHERE platform=? AND status IN ('done','cancelled') AND data!='{}' AND created<?",
                                (self.P, now - PRIVACY_D * 86400)):
                    self.wipe_docs(oid, notify=False)
            except Exception as e: print(self.P, "housekeeping:", e)
            time.sleep(60)

    def profile(self):
        """نام و توضیحات ربات را طوری تنظیم می‌کند که با جستجوی فارسی پیدا شود."""
        if self.P != "telegram": return
        try:
            self.api.call("setMyName", name=C.BOT_DISPLAY_NAME)
            self.api.call("setMyShortDescription", short_description=C.BOT_SHORT_DESC)
            self.api.call("setMyDescription", description=C.BOT_DESC)
            self.api.call("setMyCommands", commands=[{"command": "start", "description": "منوی خدمات کافینت آنلاین"},
                                                    {"command": "help", "description": "راهنما و پشتیبانی"}])
        except Exception as e: print(self.P, "profile:", e)

    def run(self):
        print(f"✅ ربات روی {self.P} اجرا شد.")
        threading.Thread(target=self.profile, daemon=True).start()
        threading.Thread(target=self.housekeeping, daemon=True).start()
        while True:
            try:
                for ev in self.api.poll():
                    try:
                        if ev[0] == "msg": self.on_msg(*ev[1:])
                        else: self.on_btn(*ev[1:])
                    except Exception as e: print(self.P, "error:", e)
            except Exception as e:
                print(self.P, "poll error:", e); time.sleep(5)

def main():
    wizard()
    print(f"\n🔐 کد مدیر: برای مدیر شدن، در هر ربات این را بفرستید:  /setadmin {ADMIN_CODE}\n")
    apis, T = [], C.TOKENS
    if T.get("telegram"): apis.append(BotAPI("telegram", f"https://api.telegram.org/bot{T['telegram']}/"))
    if T.get("bale"): apis.append(BotAPI("bale", f"https://tapi.bale.ai/bot{T['bale']}/"))
    if T.get("rubika"): apis.append(Rubika(T["rubika"]))
    if not apis: return print("هیچ توکنی در config.py وارد نشده.")
    for a in apis: threading.Thread(target=Shop(a).run, daemon=True).start()
    while True: time.sleep(60)

if __name__ == "__main__":
    main()

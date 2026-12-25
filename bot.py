import os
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
    for k in ("CARD_NUMBER", "CARD_OWNER", "SUPPORT_TEXT", "SHOP_NAME", "WELCOME_TEXT"):
        if st.get(k): setattr(C, k, st[k])
    if "SHIPPING_COST" in st: C.SHIPPING_COST = int(st["SHIPPING_COST"] or 0)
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
      "approved": "پرداخت تأیید شد، در حال انجام", "awaiting_quote": "در انتظار تعیین قیمت", "shipped": "ارسال شد 📦",
      "done": "انجام شد ✅", "cancelled": "لغو شده"}
EMO = {"filling": "📝", "awaiting_payment": "💳", "awaiting_review": "⏳", "approved": "🔧", "awaiting_quote": "💰",
       "shipped": "📦", "done": "✅", "cancelled": "❌"}
DELIV = {"physical": "📦 ارسال فیزیکی (پستی)", "digital": "💾 فایل دیجیتال (تحویل فوری)", "service": "🤝 خدمت (هماهنگی با فروشنده)"}
PAGE = 8
def shipping(): return int(getattr(C, "SHIPPING_COST", 0) or 0)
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
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, price INTEGER, description TEXT,
  delivery_type TEXT, photo TEXT, digital_file TEXT, stock INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created REAL, updated REAL);
CREATE TABLE IF NOT EXISTS support(id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT, user_id TEXT, chat_id TEXT,
  text TEXT, created REAL, answered INTEGER DEFAULT 0);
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

# ---------- محصولات (جدا از خدمات کافی‌نت؛ مدیر از داخل ربات اضافه می‌کند) ----------
PCOLS = ("id", "name", "price", "description", "delivery_type", "photo", "digital_file", "stock", "active", "created", "updated")
def product(pid):
    try: pid = int(pid)
    except (TypeError, ValueError): return None
    r = q("SELECT " + ",".join(PCOLS) + " FROM products WHERE id=? AND active>=0", (pid,), one=True)
    if not r: return None
    p = dict(zip(PCOLS, r))
    for k in ("photo", "digital_file"):
        try: p[k] = json.loads(p[k]) if p[k] else None
        except Exception: p[k] = None
    return p
def products(active_only=True):
    rows = q("SELECT id FROM products WHERE " + ("active=1" if active_only else "active>=0") + " ORDER BY id")
    return [product(r[0]) for r in rows]
def pid_of(sid): return sid[5:] if isinstance(sid, str) and sid.startswith("prod:") else None
def sv(sid):
    """اطلاعات خدمت یا محصول یک سفارش (سفارش محصول با service='prod:<id>' در همان جدول سفارش‌ها ذخیره می‌شود)."""
    if sid in SERV: return SERV[sid]
    pid = pid_of(sid)
    if pid is not None:
        p = product(pid) or (dict(zip(PCOLS, q("SELECT " + ",".join(PCOLS) + " FROM products WHERE id=?", (pid,), one=True) or ())) or {})
        return {"id": sid, "title": "🛍 " + (p.get("name") or f"محصول #{pid}"), "price": p.get("price"), "fields": [],
                "cat": "products", "delivery": p.get("delivery_type")}
    return {"id": sid, "title": str(sid), "price": None, "fields": [], "cat": ""}
def title_of(sid): return sv(sid)["title"]
def ptext(p, admin=False):
    t = f"🛍 {p['name']}\n💰 قیمت: {fmt(p['price'])} تومان\n🚚 تحویل: {DELIV.get(p['delivery_type'], p['delivery_type'])}"
    if p["delivery_type"] == "physical":
        t += f"\n📦 موجودی: {p['stock']}" if admin else ("\n✅ موجود" if p["stock"] > 0 else "\n⛔ ناموجود")
    if p.get("description"): t += f"\n\n{p['description']}"
    if admin:
        t += f"\n\nکد محصول: {p['id']} — وضعیت: {'🟢 فعال' if p['active'] == 1 else '⚪️ غیرفعال'}"
        if p["delivery_type"] == "digital": t += "\nفایل دیجیتال: " + ("✅ ثبت شده" if p.get("digital_file") else "❌ ثبت نشده")
    return t

class Shop:
    def __init__(self, api):
        self.api, self.P = api, api.name
        self.admins = {str(a) for a in C.ADMIN_IDS.get(self.P, [])}
        self.sessions, self.waiting_code, self.admin_send = {}, {}, {}
        self.wait_discount, self.wait_support, self.wait_broadcast = set(), set(), set()
        self.last_order, self.pending_fwd, self.wait_quote = {}, {}, {}
        self.wait_ai, self.wait_price, self.wait_tool, self.wait_docs = set(), {}, {}, {}
        self.buy, self.padd, self.pedit, self.wait_set, self.wait_reply = {}, {}, {}, {}, {}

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
        if q("SELECT 1 FROM products WHERE active=1 LIMIT 1", one=True):
            b.insert(0, [("🛍 محصولات", "shop:0")])
        b.append([("📦 سفارش‌های من", "my"), ("🎁 معرفی به دوستان", "ref")])
        b.insert(0, [("🤖 دستیار هوشمند (سؤال بپرسید)", "ai")])
        b.append([("📎 ارسال مدارک برای سفارش", "docs")])
        b.append([("💬 پشتیبانی", "support"), ("❓ سؤالات متداول", "faq")])
        hours = "" if in_work_hours() else f"\n🌙 الان خارج از ساعت کاری هستیم ({WORK[0]} تا {WORK[1]})؛ سفارش ثبت می‌شود و اول وقت انجام می‌شود."
        welcome = getattr(C, "WELCOME_TEXT", "") or "همه‌ی کارهای کافی‌نتی شما، بدون مراجعه حضوری، از همین‌جا انجام می‌شود."
        self.send(chat, f"به ربات {C.SHOP_NAME} خوش آمدید 🌹\n{welcome}"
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
        s = self.sessions[uid]; o = self.get(s["order"]); svc = sv(o["service"])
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
        svc = sv(o["service"]); base = o.get("quote") or svc.get("price") or 0
        disc = o.get("discount", 0) or 0
        u = self.user(uid) or {"credit": 0}
        after = max(base - disc, 0)
        credit = min(u["credit"], after)
        return base, disc, credit, after - credit

    def invoice(self, chat, uid, o):
        svc = sv(o["service"])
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
            if not self.reserve(o):
                o["status"] = "cancelled"; self.save(o)
                return self.send(chat, "⛔ موجودی این محصول برای این تعداد کافی نیست.", [[("🛍 محصولات", "shop:0")]])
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
        svc = sv(o["service"])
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
        return f"📦 سفارش {oid}\nخدمت: {sv(o['service'])['title']}\nوضعیت: {FA.get(o['status'], o['status'])}"

    # ---------- رویداد پیام ----------
    def on_msg(self, chat, uid, text, has_file, mid):
        uid = str(uid); text = (text or "").strip()
        if text.startswith("/start"):
            parts = text.split()
            ref = parts[1][4:] if len(parts) > 1 and parts[1].startswith("ref_") else None
            self.register(uid, chat, ref)
            self.sessions.pop(uid, None); self.waiting_code.pop(uid, None)
            self.wait_discount.discard(uid); self.wait_support.discard(uid); self.buy.pop(uid, None)
            return self.menu(chat)
        self.register(uid, chat)
        if text == "/help": return self.on_btn(chat, uid, "faq")
        if text == "/myid": return self.send(chat, f"آیدی شما در {self.P}: {chat}")
        if text and text.split()[0].split("@")[0] in ("/setadmin", "/claim") and text.split()[-1] == ADMIN_CODE:
            self.admins.add(uid)
            st = load_settings(); st.setdefault("ADMIN_IDS", {}).setdefault(self.P, [])
            if uid not in map(str, st["ADMIN_IDS"][self.P]): st["ADMIN_IDS"][self.P].append(uid)
            save_settings(st)
            return self.send(chat, "✅ شما مدیر این ربات شدید. برای پنل مدیریت /panel را بفرستید.")
        if uid in self.buy and not text.startswith("/"): return self.buy_step(chat, uid, text, has_file)
        if uid in self.admins and self.admin_msg(chat, uid, text, has_file, mid): return
        if uid in self.waiting_code and text:
            oid = self.waiting_code.pop(uid)
            self.to_admins(f"🔑 کد ارسالی مشتری برای سفارش {oid}:\n{text}")
            return self.send(chat, "کد دریافت شد ✅ کار شما در حال انجام است.")
        if uid in self.wait_support:
            self.wait_support.discard(uid)
            q("INSERT INTO support(platform,user_id,chat_id,text,created) VALUES(?,?,?,?,?)",
              (self.P, uid, str(chat), text or "(فایل)", time.time()), commit=True)
            if has_file:
                for a in self.admins: self.api.forward(a, chat, mid)
            self.to_admins(f"💬 پیام پشتیبانی از کاربر {uid}:\n{text or '(فایل)'}\n\nدکمه‌ی «پاسخ به مشتری» را بزنید و پیام بعدی‌تان (متن یا فایل) برای او می‌رود.\n(یا: /reply {chat} متن پاسخ)",
                           [[("↩️ پاسخ به مشتری", f"srep:{chat}")]])
            return self.send(chat, "پیام شما به پشتیبانی رسید ✅ پاسخ همین‌جا برایتان می‌آید.")
        if uid in self.wait_docs and has_file and uid not in self.sessions:
            oid = self.wait_docs[uid]; o = self.get(oid)
            if o:
                o["data"].setdefault("_extra", []).append(mid); self.save(o)
                for a in self.admins:
                    self.send(a, f"📎 مدرک جدید از مشتری برای سفارش {oid} — {sv(o['service'])['title']}" + (f"\nتوضیح: {text}" if text else ""))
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
            s = self.sessions[uid]; o = self.get(s["order"]); name, kind = sv(o["service"])["fields"][s["step"]]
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
            o = self.get(oid)
            if not self.reserve(o):
                o["status"] = "cancelled"; self.save(o)
                self.to_admins(f"⚠️ رسید سفارش {oid} رسید ولی موجودی «{title_of(o['service'])}» کافی نبود؛ سفارش لغو شد. لطفاً مبلغ را به مشتری برگردانید.")
                for a in self.admins: self.api.forward(a, chat, mid)
                return self.send(chat, f"⛔ متأسفانه موجودی این محصول تمام شد و سفارش {oid} لغو شد. مبلغ واریزی شما برگردانده می‌شود.\n{C.SUPPORT_TEXT}")
            o["status"] = "awaiting_review"; self.save(o); self.set_col(oid, "paid_at", time.time())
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
        o["discount"] = (o.get("quote") or sv(o["service"]).get("price") or 0) * pct // 100
        self.send(chat, f"🎉 کد تخفیف {pct}٪ اعمال شد.")
        self.invoice(chat, uid, o)

    # ---------- رویداد دکمه ----------
    def on_btn(self, chat, uid, d):
        uid = str(uid); self.register(uid, chat)
        if d == "home": self.wait_ai.discard(uid); self.wait_tool.pop(uid, None); self.wait_docs.pop(uid, None); self.buy.pop(uid, None); return self.menu(chat)
        if d.startswith("shop:"): return self.shop_page(chat, d[5:])
        if d.startswith("pv:"): return self.product_card(chat, d[3:])
        if d.startswith("buy:"): return self.buy_start(chat, uid, d[4:])
        if d == "bcancel":
            self.buy.pop(uid, None); self.send(chat, "خرید لغو شد."); return self.menu(chat)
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
            svc = sv(o["service"])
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
                             [[(f"{r[0]} — {title_of(r[1])}", "docs:" + r[0])] for r in rows] + [[("🔙 منوی اصلی", "home")]])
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
            rows = q("SELECT id,service,status,amount FROM orders WHERE platform=? AND user_id=? AND status!='filling' ORDER BY created DESC LIMIT 5",
                     (self.P, uid))
            if not rows: return self.send(chat, "هنوز سفارشی ندارید.", [[("🔙 منوی اصلی", "home")]])
            body = "\n\n".join(f"{EMO.get(r[2], '•')} {r[0]}\n{title_of(r[1])}\nوضعیت: {FA.get(r[2], r[2])}"
                                + (f" — {fmt(r[3])} تومان" if r[3] else "") for r in rows)
            return self.send(chat, "📦 سفارش‌های اخیر شما (۵ مورد آخر):\n\n" + body + "\n\nبرای جزئیات، کد سفارش (مثل DT123456) را بفرستید.",
                             [[("🔙 منوی اصلی", "home")]])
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
            if self.store_admin_btn(chat, uid, d): return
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
        if cmd in ("/panel", "/admin"):
            for st in (self.padd, self.pedit, self.wait_set, self.wait_reply): st.pop(uid, None)
            self.admin_panel(chat, uid, "home"); return True
        if cmd == "/stats": self.admin_panel(chat, uid, "stats"); return True
        if cmd == "/pending": self.admin_panel(chat, uid, "pending"); return True
        if cmd in ("/ok", "/no", "/done", "/code", "/wipe", "/ship") and len(parts) > 1:
            self.admin_action(chat, cmd[1:], parts[1]); return True
        if cmd == "/send" and len(parts) > 1:
            self.admin_send[uid] = parts[1]; self.send(chat, "فایل یا متن نتیجه را بفرستید."); return True
        if self.store_admin_msg(chat, uid, text, has_file, mid): return True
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
            self.send(parts[1], f"💬 پاسخ پشتیبانی {C.SHOP_NAME}:\n{' '.join(parts[2:])}"); self.send(chat, "پاسخ ارسال شد.")
            q("UPDATE support SET answered=1 WHERE platform=? AND (chat_id=? OR user_id=?)", (self.P, parts[1], parts[1]), commit=True)
            return True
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
             [("🤖 تنظیم دستیار هوشمند", "adm:ai"), ("📣 پیام همگانی", "adm:bc")],
             [("🛍 محصولات / افزودن محصول", "adm:products")],
             [("💬 پشتیبانی", "adm:support"), ("⚙️ تنظیمات فروشگاه", "adm:settings")],
             [("🧪 بررسی سلامت ربات", "adm:health")]]
        if page == "home":
            op = q("SELECT COUNT(*) FROM support WHERE platform=? AND answered=0", (self.P,), one=True)[0]
            return self.send(chat, f"🛠 پنل مدیریت {C.SHOP_NAME} ({self.P})" + (f"\n💬 {op} پیام پشتیبانی بی‌پاسخ" if op else ""), b)
        if page in ("products", "support", "settings", "health"): return self.store_admin_page(chat, uid, page)
        if page == "stats":
            day = time.time() - 86400; month = time.time() - 30 * 86400
            def agg(since):
                r = q("SELECT COUNT(*), COALESCE(SUM(amount),0) FROM orders WHERE platform=? AND status IN ('approved','shipped','done') AND COALESCE(paid_at,created)>=?",
                      (self.P, since), one=True)
                return r
            d1, m1 = agg(day), agg(month)
            users = q("SELECT COUNT(*) FROM users WHERE platform=?", (self.P,), one=True)[0]
            rt = q("SELECT AVG(rating), COUNT(rating) FROM orders WHERE platform=? AND rating IS NOT NULL", (self.P,), one=True)
            top = q("SELECT service, COUNT(*) c FROM orders WHERE platform=? AND status IN ('approved','shipped','done') GROUP BY service ORDER BY c DESC LIMIT 3", (self.P,))
            tops = "\n".join(f"  • {title_of(s)}: {c}" for s, c in top) or "  —"
            return self.send(chat, f"📊 آمار {self.P}\n\n۲۴ ساعت اخیر: {d1[0]} سفارش — {fmt(d1[1])} تومان\n"
                                   f"۳۰ روز اخیر: {m1[0]} سفارش — {fmt(m1[1])} تومان\n👥 کاربران: {users}\n"
                                   f"⭐ میانگین امتیاز: {round(rt[0], 1) if rt[0] else '—'} ({rt[1]} رأی)\n🔥 پرطرفدارها:\n{tops}", b)
        if page == "pending":
            rows = q("SELECT id, service, status, amount FROM orders WHERE platform=? AND status IN ('awaiting_quote','awaiting_review','approved','shipped') ORDER BY created", (self.P,))
            if not rows: return self.send(chat, "صف خالی است ✅", b)
            for oid, s, st, amt in rows[:15]:
                dv = sv(s).get("delivery")
                bb = [[("💰 تعیین قیمت", "quote:" + oid)]] if st == "awaiting_quote" else \
                     [[("✅ تأیید", "ok:" + oid), ("⛔ رد", "no:" + oid)]] if st == "awaiting_review" else \
                     [[("✅ تکمیل", "done:" + oid)]] if st == "shipped" else \
                     [[("📦 ارسال شد", "ship:" + oid), ("✅ تکمیل", "done:" + oid)]] if dv == "physical" else \
                     [[("🔑 کد", "code:" + oid), ("📤 نتیجه", "send:" + oid), ("📬 انجام شد", "done:" + oid)]]
                self.send(chat, f"{oid} — {title_of(s)}\n{FA[st]} — {fmt(amt or 0)} تومان", bb)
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
        smap, cats = dict(SERV), dict(CATS, products="🛍 محصولات فروشگاه")
        for pid, pname in q("SELECT id, name FROM products"): smap[f"prod:{pid}"] = {"title": "🛍 " + pname, "cat": "products"}
        try: rep = REP.build(q, kind, smap, cats)
        except ValueError: return
        self.send(chat, REP.text(rep, fmt))
        data, name = REP.excel(rep, smap, C.SHOP_NAME)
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
            eta = sv(o["service"]).get("eta")
            svc = sv(o["service"])
            cname = next((v for k, v in o["data"].items() if isinstance(v, str) and "نام" in k), "")
            if cname: self.set_col(oid, "customer", cname[:60])
            base = o.get("quote") or svc.get("price") or 0; disc = o.get("discount") or 0
            diff = (o["amount"] or 0) - max(base - disc, 0)
            png = self.invoice_png(o, svc, base, disc, -diff if diff < 0 else 0, diff if diff > 0 else 0, paid=True)
            if png: self.send_photo(o["user"], png, f"🧾 رسید پرداخت سفارش {oid} — {C.SHOP_NAME}")
            if pid_of(o["service"]) is not None: return self.product_approved(chat, o)
            self.send(o["user"], f"🎉 پرداخت سفارش {oid} تأیید شد و سفارش شما ثبت نهایی شد. کار شما در حال انجام است."
                                 + (f"\n⏱ زمان تقریبی: {eta}" if eta else "") + f"\n{C.SUPPORT_TEXT}")
            self.send(chat, f"سفارش {oid} تأیید شد.", [[("🔑 درخواست کد از مشتری", "code:" + oid)], [("📤 ارسال نتیجه به مشتری", "send:" + oid)],
                       [("📬 کار انجام شد", "done:" + oid)]])
        elif act == "no" and o["status"] == "awaiting_review":
            self.unreserve(o)
            o["status"] = "awaiting_payment"; self.save(o)
            self.send(o["user"], f"⛔ رسید سفارش {oid} تأیید نشد. لطفاً رسید صحیح با مبلغ {fmt(o['amount'] or 0)} تومان را بفرستید.\n{C.SUPPORT_TEXT}")
            self.send(chat, f"رسید {oid} رد شد.")
        elif act == "code" and o["status"] == "approved":
            self.waiting_code[o["user"]] = oid
            self.send(o["user"], f"🔑 برای ادامه‌ی سفارش {oid}، یک کد تأیید به گوشی شما پیامک شده. لطفاً کد را همین‌جا بفرستید.")
            self.send(chat, f"از مشتری {oid} کد خواسته شد؛ به محض ارسال برایتان می‌آید.")
        elif act == "ship" and o["status"] == "approved":
            o["status"] = "shipped"; self.save(o)
            self.send(o["user"], f"📦 سفارش {oid} ({title_of(o['service'])}) برایتان ارسال شد.\n{C.SUPPORT_TEXT}")
            self.send(chat, f"سفارش {oid}: «ارسال شد» ثبت و به مشتری اطلاع داده شد.", [[("✅ تکمیل", "done:" + oid)]])
        elif act == "done" and o["status"] in ("approved", "shipped"):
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

    # ---------- فروشگاه محصولات (مشتری) ----------
    def shop_page(self, chat, page):
        items = products()
        if not items: return self.send(chat, "در حال حاضر محصول فعالی برای نمایش نیست.", [[("🔙 منوی اصلی", "home")]])
        pages = (len(items) + PAGE - 1) // PAGE
        n = max(0, min(to_int(page) or 0, pages - 1))
        b = [[(f"{p['name'][:40]} | {fmt(p['price'])} تومان", f"pv:{p['id']}")] for p in items[n * PAGE:(n + 1) * PAGE]]
        nav = []
        if n > 0: nav.append(("◀️ قبلی", f"shop:{n - 1}"))
        if n < pages - 1: nav.append(("بعدی ▶️", f"shop:{n + 1}"))
        if nav: b.append(nav)
        b.append([("🔙 منوی اصلی", "home")])
        self.send(chat, f"🛍 محصولات {C.SHOP_NAME}\nمحصول موردنظر را انتخاب کنید (صفحه {n + 1} از {pages}):", b)

    def product_card(self, chat, pid):
        p = product(pid)
        if not p or p["active"] != 1: return self.send(chat, "این محصول در دسترس نیست.", [[("🛍 محصولات", "shop:0")]])
        if p.get("photo"):
            try: self.api.forward(chat, p["photo"]["chat"], p["photo"]["mid"])
            except Exception as e: print(self.P, "product photo", e)
        b = [] if p["delivery_type"] == "physical" and p["stock"] < 1 else [[("🛒 خرید", f"buy:{p['id']}")]]
        self.send(chat, ptext(p), b + [[("🔙 لیست محصولات", "shop:0"), ("🏠 منوی اصلی", "home")]])

    def buy_start(self, chat, uid, pid):
        p = product(pid)
        if not p or p["active"] != 1: return self.send(chat, "این محصول در دسترس نیست.", [[("🛍 محصولات", "shop:0")]])
        if p["delivery_type"] == "physical" and p["stock"] < 1: return self.send(chat, "⛔ این محصول فعلاً ناموجود است.", [[("🛍 محصولات", "shop:0")]])
        if p["delivery_type"] == "digital" and not p.get("digital_file"):
            return self.send(chat, "این محصول موقتاً قابل خرید نیست. لطفاً بعداً امتحان کنید.", [[("🛍 محصولات", "shop:0")]])
        self.sessions.pop(uid, None); self.wait_ai.discard(uid)
        first = "qty" if p["delivery_type"] == "physical" else "name"
        self.buy[uid] = {"pid": p["id"], "step": first, "d": {}}
        ask = f"چند عدد می‌خواهید؟ (موجودی: {p['stock']})" if first == "qty" else "نام و نام خانوادگی خود را بفرستید:"
        self.send(chat, f"🛒 خرید «{p['name']}»\n{ask}", [[("❌ لغو خرید", "bcancel")]])

    def buy_step(self, chat, uid, text, has_file):
        st = self.buy[uid]; p = product(st["pid"]); d = st["d"]; cancel = [[("❌ لغو خرید", "bcancel")]]
        if not p or p["active"] != 1:
            self.buy.pop(uid, None); return self.send(chat, "این محصول دیگر در دسترس نیست.", [[("🛍 محصولات", "shop:0")]])
        if not text: return self.send(chat, "لطفاً به صورت متن بفرستید.", cancel)
        step = st["step"]
        if step == "qty":
            n = to_int(text)
            if not n or n < 1: return self.send(chat, "فقط تعداد را به عدد بفرستید (مثلاً ۲).", cancel)
            if n > p["stock"]: return self.send(chat, f"⛔ موجودی این محصول فقط {p['stock']} عدد است. تعداد کمتری بفرستید.", cancel)
            d["_qty"] = n; st["step"] = "name"
            return self.send(chat, "نام و نام خانوادگی گیرنده را بفرستید:", cancel)
        if step == "name":
            d["نام گیرنده"] = text[:80]; st["step"] = "phone"
            return self.send(chat, "📱 شماره موبایل خود را بفرستید (مثلاً ۰۹۱۲۳۴۵۶۷۸۹):", cancel)
        if step == "phone":
            ph = re.sub(r"\D", "", text.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")))
            if not 10 <= len(ph) <= 13: return self.send(chat, "شماره معتبر نیست. شماره موبایل را کامل بفرستید (مثلاً ۰۹۱۲۳۴۵۶۷۸۹).", cancel)
            d["شماره تماس"] = ph
            if p["delivery_type"] == "physical":
                st["step"] = "addr"; return self.send(chat, "🏠 آدرس کامل پستی (شهر، خیابان، پلاک، کد پستی) را بفرستید:", cancel)
            if p["delivery_type"] == "service":
                st["step"] = "details"; return self.send(chat, "📝 توضیحات یا جزئیات درخواست خود را بنویسید:", cancel)
            return self.buy_finish(chat, uid, p)
        if step == "addr": d["آدرس"] = text[:300]; return self.buy_finish(chat, uid, p)
        if step == "details": d["توضیحات"] = text[:500]; return self.buy_finish(chat, uid, p)

    def buy_finish(self, chat, uid, p):
        st = self.buy.pop(uid); qty = int(st["d"].get("_qty", 1))
        ship = shipping() if p["delivery_type"] == "physical" else 0
        data = {"محصول": p["name"]}
        if p["delivery_type"] == "physical": data["تعداد"] = str(qty)
        data["قیمت واحد"] = f"{fmt(p['price'])} تومان"
        if ship: data["هزینه ارسال"] = f"{fmt(ship)} تومان"
        data.update({k: v for k, v in st["d"].items()})
        o = {"id": "DT" + str(random.randint(100000, 999999)), "user": uid, "service": f"prod:{p['id']}", "data": data,
             "status": "filling", "quote": p["price"] * qty + ship}
        self.save(o)
        self.invoice(chat, uid, o)

    def reserve(self, o):
        """کم کردن موجودی محصول فیزیکی هنگام ارسال رسید؛ اگر موجودی کافی نباشد False."""
        pid = pid_of(o["service"])
        if pid is None or o["data"].get("_reserved"): return True
        p = product(pid)
        if not p: return False
        if p["delivery_type"] != "physical": return True
        qty = int(o["data"].get("_qty", 1))
        with lock:
            cur = db.execute("UPDATE products SET stock=stock-?, updated=? WHERE id=? AND stock>=?", (qty, time.time(), p["id"], qty))
            db.commit(); ok = cur.rowcount > 0
        if ok: o["data"]["_reserved"] = qty; self.save(o)
        return ok

    def unreserve(self, o):
        qty = o["data"].pop("_reserved", None)
        if pid_of(o["service"]) is None or not qty: return
        q("UPDATE products SET stock=stock+?, updated=? WHERE id=?", (int(qty), time.time(), int(pid_of(o["service"]))), commit=True)
        self.save(o)

    def product_approved(self, chat, o):
        oid = o["id"]; dv = sv(o["service"]).get("delivery"); p = product(pid_of(o["service"]))
        if dv == "digital":
            f = (p or {}).get("digital_file")
            sent = None
            if f:
                self.send(o["user"], f"🎉 پرداخت سفارش {oid} تأیید شد. فایل محصول شما 👇")
                try: sent = self.api.forward(o["user"], f["chat"], f["mid"])
                except Exception as e: print(self.P, "digital", e)
            if sent:
                self.send(chat, f"✅ سفارش {oid} تأیید شد و فایل محصول خودکار برای مشتری ارسال شد.")
                return self.admin_action(chat, "done", oid)
            self.send(o["user"], f"🎉 پرداخت سفارش {oid} تأیید شد. فایل محصول به‌زودی همین‌جا برایتان ارسال می‌شود.\n{C.SUPPORT_TEXT}")
            return self.send(chat, f"⚠️ سفارش {oid} تأیید شد ولی ارسال خودکار فایل ممکن نشد. فایل را دستی بفرستید.",
                             [[("📤 ارسال نتیجه به مشتری", "send:" + oid)], [("✅ تکمیل", "done:" + oid)]])
        if dv == "physical":
            self.send(o["user"], f"🎉 پرداخت سفارش {oid} تأیید شد. سفارش شما آماده‌سازی و به‌زودی ارسال می‌شود 📦\n{C.SUPPORT_TEXT}")
            return self.send(chat, f"سفارش {oid} تأیید شد.\n{lines_of(o)}", [[("📦 ارسال شد", "ship:" + oid)], [("✅ تکمیل", "done:" + oid)]])
        self.send(o["user"], f"🎉 پرداخت سفارش {oid} تأیید شد. برای هماهنگی با شما تماس می‌گیریم.\n{C.SUPPORT_TEXT}")
        self.send(chat, f"سفارش {oid} تأیید شد.\n{lines_of(o)}", [[("📤 ارسال نتیجه به مشتری", "send:" + oid)], [("✅ تکمیل", "done:" + oid)]])

    # ---------- فروشگاه محصولات، پشتیبانی و تنظیمات (مدیر) ----------
    SETS = (("SHOP_NAME", "🏷 نام فروشگاه"), ("CARD_NUMBER", "💳 شماره کارت"), ("CARD_OWNER", "👤 نام صاحب کارت"),
            ("SHIPPING_COST", "🚚 هزینه ارسال"), ("WELCOME_TEXT", "👋 پیام خوش‌آمدگویی"), ("SUPPORT_TEXT", "☎️ متن پشتیبانی"))

    def store_admin_page(self, chat, uid, page):
        back = [("🔙 پنل مدیریت", "adm:home")]
        if page == "products":
            items = products(active_only=False)
            b = [[("➕ افزودن محصول", "padd:new")]]
            b += [[(f"{'🟢' if p['active'] == 1 else '⚪️'} {p['name'][:35]} | {fmt(p['price'])}", f"pa:{p['id']}")] for p in items[:40]]
            return self.send(chat, f"🛍 محصولات فروشگاه ({len(items)} محصول)\nبرای مدیریت روی هر محصول بزنید:", b + [back])
        if page == "support":
            tot, op, day = q("SELECT COUNT(*), COALESCE(SUM(answered=0),0), COALESCE(SUM(created>=?),0) FROM support WHERE platform=?",
                             (time.time() - 86400, self.P), one=True)
            self.send(chat, f"💬 خلاصه پشتیبانی ({self.P})\nکل پیام‌ها: {tot}\nبی‌پاسخ: {op}\n۲۴ ساعت اخیر: {day}", [back])
            for c, txt in q("SELECT chat_id, text FROM support WHERE platform=? AND answered=0 ORDER BY created DESC LIMIT 5", (self.P,)):
                self.send(chat, f"✉️ از {c}:\n{txt}", [[("↩️ پاسخ به مشتری", f"srep:{c}")]])
            return
        if page == "settings":
            self.wait_set.pop(uid, None)
            card = C.CARD_NUMBER if "6037-0000" not in C.CARD_NUMBER else "ثبت نشده"
            t = (f"⚙️ تنظیمات فروشگاه\n\n🏷 نام فروشگاه: {C.SHOP_NAME}\n💳 شماره کارت: {card}\n👤 صاحب کارت: {C.CARD_OWNER}\n"
                 f"🚚 هزینه ارسال: {fmt(shipping())} تومان\n👋 خوش‌آمدگویی: {getattr(C, 'WELCOME_TEXT', '') or '(پیش‌فرض)'}\n☎️ {C.SUPPORT_TEXT}\n\nکدام را تغییر می‌دهید؟")
            return self.send(chat, t, [[("✏️ " + fa, "set:" + k)] for k, fa in self.SETS] + [back])
        if page == "health":
            chk = []
            for pf, fa in (("telegram", "تلگرام"), ("bale", "بله"), ("rubika", "روبیکا")):
                chk.append(f"✅ توکن {fa}" if C.TOKENS.get(pf) else f"⚪️ توکن {fa} خالی است (این پیام‌رسان اجرا نمی‌شود)")
            chk.append(f"✅ مدیر این پیام‌رسان ({len(self.admins)} نفر)" if self.admins else "❌ مدیری ثبت نشده")
            cd = re.sub(r"\D", "", C.CARD_NUMBER)
            chk.append("✅ شماره کارت" if len(cd) == 16 and "6037-0000" not in C.CARD_NUMBER else "❌ شماره کارت ثبت نشده یا نامعتبر است")
            chk.append("✅ نام صاحب کارت" if C.CARD_OWNER and C.CARD_OWNER != "نام صاحب کارت" else "❌ نام صاحب کارت ثبت نشده")
            try:
                n_o = q("SELECT COUNT(*) FROM orders", one=True)[0]; n_p = q("SELECT COUNT(*) FROM products WHERE active=1", one=True)[0]
                nofile = q("SELECT COUNT(*) FROM products WHERE active=1 AND delivery_type='digital' AND (digital_file IS NULL OR digital_file='')", one=True)[0]
                chk.append(f"✅ پایگاه داده ({n_o} سفارش، {n_p} محصول فعال)")
                if nofile: chk.append(f"⚠️ {nofile} محصول دیجیتال بدون فایل")
            except Exception as e: chk.append(f"❌ پایگاه داده: {e}")
            chk.append("✅ فاکتور تصویری" if INV and getattr(INV, "OK", False) else "⚪️ فاکتور تصویری غیرفعال (فاکتور متنی ارسال می‌شود)")
            return self.send(chat, "🧪 بررسی سلامت ربات\n\n" + "\n".join(chk), [back])

    def product_admin(self, chat, pid):
        p = product(pid)
        if not p: return self.send(chat, "محصول پیدا نشد.", [[("🛍 محصولات", "adm:products")]])
        if p.get("photo"):
            try: self.api.forward(chat, p["photo"]["chat"], p["photo"]["mid"])
            except Exception: pass
        b = [[("⚪️ غیرفعال کردن" if p["active"] == 1 else "🟢 فعال کردن", f"pat:{p['id']}")],
             [("💰 ویرایش قیمت", f"pap:{p['id']}")]]
        if p["delivery_type"] == "physical": b.append([("📦 ویرایش موجودی", f"pas:{p['id']}")])
        if p["delivery_type"] == "digital": b.append([("💾 تعویض فایل دیجیتال", f"paf:{p['id']}")])
        b += [[("🗑 حذف محصول", f"pad:{p['id']}")], [("🔙 لیست محصولات", "adm:products")]]
        self.send(chat, ptext(p, admin=True), b)

    def padd_ask(self, chat, uid):
        st = self.padd[uid]; step = st["step"]; c = [("❌ لغو", "padd:cancel")]
        if step == "name": return self.send(chat, "➕ افزودن محصول\nنام محصول یا خدمت را بفرستید:", [c])
        if step == "price": return self.send(chat, "💰 قیمت را به تومان بفرستید (فقط عدد):", [c])
        if step == "desc": return self.send(chat, "📝 توضیحات محصول را بفرستید:", [[("⏭ رد کردن", "padd:skip")], c])
        if step == "type":
            return self.send(chat, "🚚 این محصول چطور تحویل داده می‌شود؟", [[(t, "ptype:" + k)] for k, t in DELIV.items()] + [c])
        if step == "photo": return self.send(chat, "🖼 یک عکس برای نمایش محصول بفرستید:", [[("⏭ رد کردن", "padd:skip")], c])
        if step == "stock": return self.send(chat, "📦 موجودی (تعداد) را بفرستید:", [c])
        if step == "file": return self.send(chat, "💾 فایل اصلی محصول را بفرستید (به صورت فایل یا عکس). همین فایل بعد از تأیید پرداخت خودکار برای مشتری می‌رود:", [c])
        if step == "preview":
            d = st["d"]
            if d.get("photo"):
                try: self.api.forward(chat, d["photo"]["chat"], d["photo"]["mid"])
                except Exception: pass
            pv = dict(d, id="—", active=1)
            t = "👀 پیش‌نمایش محصول\n\n" + ptext(pv, admin=True).split("\n\nکد محصول")[0]
            if d["delivery_type"] == "digital": t += "\nفایل دیجیتال: ✅ دریافت شد"
            return self.send(chat, t, [[("✅ انتشار", "padd:pub"), ("❌ لغو", "padd:cancel")]])

    def padd_next(self, chat, uid):
        st = self.padd[uid]; d = st["d"]
        order = ["name", "price", "desc", "type", "photo"] + {"physical": ["stock"], "digital": ["file"]}.get(d.get("delivery_type"), []) + ["preview"]
        st["step"] = order[order.index(st["step"]) + 1]
        self.padd_ask(chat, uid)

    def store_admin_btn(self, chat, uid, d):
        if d == "padd:new":
            self.padd[uid] = {"step": "name", "d": {"description": "", "stock": 0, "photo": None, "digital_file": None}}
            self.padd_ask(chat, uid); return True
        if d.startswith("padd:") or d.startswith("ptype:"):
            st = self.padd.get(uid)
            if d == "padd:cancel" or not st:
                self.padd.pop(uid, None); self.send(chat, "افزودن محصول لغو شد.", [[("🛍 محصولات", "adm:products")]]); return True
            if d == "padd:skip" and st["step"] in ("desc", "photo"): self.padd_next(chat, uid); return True
            if d.startswith("ptype:") and st["step"] == "type" and d[6:] in DELIV:
                st["d"]["delivery_type"] = d[6:]; self.padd_next(chat, uid); return True
            if d == "padd:pub" and st["step"] == "preview":
                x = self.padd.pop(uid)["d"]; now = time.time()
                with lock:
                    cur = db.execute("INSERT INTO products(name,price,description,delivery_type,photo,digital_file,stock,active,created,updated) VALUES(?,?,?,?,?,?,?,1,?,?)",
                                     (x["name"], x["price"], x["description"], x["delivery_type"], json.dumps(x["photo"]) if x["photo"] else None,
                                      json.dumps(x["digital_file"]) if x["digital_file"] else None, x["stock"], now, now))
                    db.commit(); pid = cur.lastrowid
                self.send(chat, f"✅ محصول منتشر شد. کد محصول: {pid}\nمشتری‌ها آن را در منوی «🛍 محصولات» می‌بینند.",
                          [[("➕ افزودن محصول دیگر", "padd:new")], [("🛍 محصولات", "adm:products")]])
                return True
            self.padd_ask(chat, uid); return True
        m = re.match(r"(pa|pat|pap|pas|paf|pad|pady):(\d+)$", d)
        if m:
            act, pid = m.group(1), m.group(2); p = product(pid)
            if not p: self.send(chat, "محصول پیدا نشد."); return True
            if act == "pa": self.product_admin(chat, pid)
            elif act == "pat":
                q("UPDATE products SET active=?, updated=? WHERE id=?", (0 if p["active"] == 1 else 1, time.time(), p["id"]), commit=True)
                self.product_admin(chat, pid)
            elif act in ("pap", "pas", "paf"):
                fld = {"pap": "price", "pas": "stock", "paf": "file"}[act]; self.pedit[uid] = (p["id"], fld)
                ask = {"price": f"قیمت فعلی: {fmt(p['price'])} تومان\nقیمت جدید را به تومان بفرستید:",
                       "stock": f"موجودی فعلی: {p['stock']}\nموجودی جدید را بفرستید:", "file": "فایل دیجیتال جدید را بفرستید:"}[fld]
                self.send(chat, f"✏️ {p['name']}\n{ask}", [[("🔙 لغو", f"pa:{p['id']}")]])
            elif act == "pad":
                self.send(chat, f"🗑 محصول «{p['name']}» حذف شود؟", [[("✅ بله، حذف شود", f"pady:{p['id']}")], [("🔙 نه", f"pa:{p['id']}")]])
            elif act == "pady":
                q("UPDATE products SET active=-1, updated=? WHERE id=?", (time.time(), p["id"]), commit=True)
                self.send(chat, f"✅ محصول «{p['name']}» حذف شد.", [[("🛍 محصولات", "adm:products")]])
            if act == "pa": self.pedit.pop(uid, None)
            return True
        if d.startswith("set:") and d[4:] in dict(self.SETS):
            self.wait_set[uid] = d[4:]
            hint = {"SHIPPING_COST": " (فقط عدد به تومان؛ ۰ یعنی رایگان)", "CARD_NUMBER": " (۱۶ رقم)"}.get(d[4:], "")
            self.send(chat, f"مقدار جدید «{dict(self.SETS)[d[4:]]}» را بفرستید{hint}:", [[("🔙 لغو", "adm:settings")]]); return True
        if d.startswith("srep:"):
            self.wait_reply[uid] = d[5:]
            self.send(chat, "✍️ پاسخ خود را بفرستید (متن، عکس یا فایل)؛ همان برای مشتری کپی می‌شود.", [[("🔙 لغو", "srepx")]]); return True
        if d == "srepx": self.wait_reply.pop(uid, None); self.send(chat, "پاسخ لغو شد."); return True
        return False

    def store_admin_msg(self, chat, uid, text, has_file, mid):
        if text.startswith("/"): return False
        if uid in self.wait_reply and (text or has_file):
            to = self.wait_reply.pop(uid)
            if has_file:
                self.send(to, f"💬 پاسخ پشتیبانی {C.SHOP_NAME}:")
                self.api.forward(to, chat, mid)
            else: self.send(to, f"💬 پاسخ پشتیبانی {C.SHOP_NAME}:\n{text}")
            q("UPDATE support SET answered=1 WHERE platform=? AND (chat_id=? OR user_id=?)", (self.P, to, to), commit=True)
            self.send(chat, "✅ پاسخ برای مشتری ارسال شد."); return True
        if uid in self.wait_set and text:
            key = self.wait_set[uid]; val = text.strip()
            if key == "SHIPPING_COST":
                val = to_int(val)
                if val is None: self.send(chat, "فقط عدد بفرستید (به تومان)."); return True
            if key == "CARD_NUMBER":
                dg = re.sub(r"\D", "", val.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")))
                if len(dg) != 16: self.send(chat, "شماره کارت باید ۱۶ رقم باشد. دوباره بفرستید."); return True
                val = "-".join(dg[i:i + 4] for i in range(0, 16, 4))
            if key == "SUPPORT_TEXT" and not val.startswith("پشتیبانی"): val = "پشتیبانی: " + val
            self.wait_set.pop(uid)
            st = load_settings(); st[key] = val; save_settings(st); load_settings()
            self.send(chat, f"✅ ذخیره شد: {dict(self.SETS)[key]} = {fmt(val) + ' تومان' if key == 'SHIPPING_COST' else val}", [[("⚙️ تنظیمات", "adm:settings")], [("🔙 پنل مدیریت", "adm:home")]])
            return True
        if uid in self.pedit:
            pid, fld = self.pedit[uid]
            if fld == "file":
                if not has_file: self.send(chat, "لطفاً فایل بفرستید."); return True
                q("UPDATE products SET digital_file=?, updated=? WHERE id=?", (json.dumps({"chat": str(chat), "mid": mid}), time.time(), pid), commit=True)
            else:
                n = to_int(text)
                if n is None: self.send(chat, "فقط عدد بفرستید."); return True
                q(f"UPDATE products SET {fld}=?, updated=? WHERE id=?", (n, time.time(), pid), commit=True)
            self.pedit.pop(uid); self.send(chat, "✅ ذخیره شد."); self.product_admin(chat, pid); return True
        if uid in self.padd:
            st = self.padd[uid]; step = st["step"]; d = st["d"]
            if step == "name":
                if not text: self.send(chat, "نام محصول را به صورت متن بفرستید."); return True
                d["name"] = text[:100]
            elif step == "price":
                n = to_int(text)
                if n is None: self.send(chat, "فقط عدد بفرستید (به تومان)، مثلاً ۲۵۰۰۰۰"); return True
                d["price"] = n
            elif step == "desc":
                if not text: self.send(chat, "توضیحات را به صورت متن بفرستید یا «رد کردن» را بزنید."); return True
                d["description"] = text[:1000]
            elif step == "photo":
                if not has_file: self.send(chat, "یک عکس بفرستید یا «رد کردن» را بزنید."); return True
                d["photo"] = {"chat": str(chat), "mid": mid}
            elif step == "stock":
                n = to_int(text)
                if n is None: self.send(chat, "فقط عدد بفرستید."); return True
                d["stock"] = n
            elif step == "file":
                if not has_file: self.send(chat, "فایل محصول را بفرستید."); return True
                d["digital_file"] = {"chat": str(chat), "mid": mid}
            else:
                self.padd_ask(chat, uid); return True
            self.padd_next(chat, uid); return True
        return False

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
    on_google = os.path.exists(os.path.expanduser("~/telegram_on_google"))
    if on_google: print("ℹ️ تلگرام روی گوگل اجرا می‌شود؛ گوشی فقط روبیکا/بله را اجرا می‌کند. (برای برگشت: rm ~/telegram_on_google)")
    if T.get("telegram") and not on_google: apis.append(BotAPI("telegram", f"https://api.telegram.org/bot{T['telegram']}/"))
    if T.get("bale"): apis.append(BotAPI("bale", f"https://tapi.bale.ai/bot{T['bale']}/"))
    if T.get("rubika"): apis.append(Rubika(T["rubika"]))
    if not apis: return print("هیچ توکنی در config.py وارد نشده.")
    for a in apis: threading.Thread(target=Shop(a).run, daemon=True).start()
    while True: time.sleep(60)

if __name__ == "__main__":
    main()

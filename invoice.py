"""ساخت تصویر فاکتور حرفه‌ای با لوگوی دیجی‌تک.
نیازمندی‌ها (اختیاری): Pillow, arabic-reshaper, python-bidi==0.4.2
اگر نصب نباشند، ربات فاکتور متنی می‌فرستد.
"""
import os, io
from datetime import datetime
HERE = os.path.dirname(os.path.abspath(__file__))
try:
    from PIL import Image, ImageDraw, ImageFont
    import arabic_reshaper
    from bidi.algorithm import get_display
    OK = True
except Exception:
    OK = False

W = 1080
NAVY, TEAL, INK, MUTED, LINE, BG = (10, 37, 64), (19, 168, 158), (25, 32, 45), (110, 120, 135), (226, 232, 240), (247, 250, 252)
FA_D = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")

def _f(size, bold=False):
    p = os.path.join(HERE, "Vazirmatn-Bold.ttf" if bold else "Vazirmatn-Regular.ttf")
    try: return ImageFont.truetype(p, size, layout_engine=ImageFont.Layout.BASIC)
    except Exception: return ImageFont.truetype(p, size)

import re as _re
def _t(s):
    s = _re.sub(r"([0-9][0-9\-\s/:.]*[0-9])", lambda m: "\u202a" + m.group(1) + "\u202c", str(s))
    return get_display(arabic_reshaper.reshape(s)).replace("\u202a", "").replace("\u202c", "")
def _n(n): return f"{int(n):,}".replace(",", "٬").translate(FA_D)

def jalali(dt):
    gy, gm, gd = dt.year, dt.month, dt.day
    g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    gy2 = gy + 1 if gm > 2 else gy
    days = 355666 + (365 * gy) + ((gy2 + 3) // 4) - ((gy2 + 99) // 100) + ((gy2 + 399) // 400) + gd + g_d_m[gm - 1]
    jy = -1595 + (33 * (days // 12053)); days %= 12053
    jy += 4 * (days // 1461); days %= 1461
    if days > 365: jy += (days - 1) // 365; days = (days - 1) % 365
    jm = 1 + days // 31 if days < 186 else 7 + (days - 186) // 30
    jd = 1 + (days % 31 if days < 186 else (days - 186) % 30)
    return f"{jy}/{jm:02d}/{jd:02d}".translate(FA_D)

def _rtext(d, x_right, y, s, font, fill):
    s = _t(s); w = d.textlength(s, font=font); d.text((x_right - w, y), s, font=font, fill=fill); return w

def _wrap(d, s, font, maxw):
    words, lines, cur = str(s).split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(_t(t), font=font) <= maxw: cur = t
        else:
            if cur: lines.append(cur)
            cur = w
    if cur: lines.append(cur)
    return lines or [""]

def render(shop, oid, title, fields, rows, total, card=None, owner=None, paid=False, note=None, support=None):
    """rows: [(label, amount, sign)] sign '+' or '-'. Returns PNG bytes or None."""
    if not OK: return None
    H = 2200
    im = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(im)
    R, L = W - 60, 60
    # header band
    d.rectangle([0, 0, W, 250], fill=NAVY)
    for i in range(250):
        a = i / 250
        d.line([(0, i), (W, i)], fill=(int(NAVY[0] * (1 - a) + 14 * a), int(NAVY[1] * (1 - a) + 90 * a), int(NAVY[2] * (1 - a) + 110 * a)))
    try:
        logo = Image.open(os.path.join(HERE, "logo.png")).convert("RGBA"); logo.thumbnail((170, 170))
        im.paste(logo, (R - logo.width, 40), logo)
        lx = R - logo.width - 30
    except Exception: lx = R
    _rtext(d, lx, 55, shop, _f(56, True), (255, 255, 255))
    _rtext(d, lx, 135, "خدمات کافی‌نت و دفتر پیشخوان — آنلاین", _f(30), (190, 230, 228))
    d.text((L, 70), "DIGI TECH", font=_f(40, True), fill=(255, 255, 255))
    d.text((L, 125), "INVOICE", font=_f(26), fill=(150, 210, 205))
    y = 290
    # title + meta card
    _rtext(d, R, y, "فاکتور فروش" if not paid else "رسید پرداخت", _f(46, True), INK)
    st = "پرداخت‌شده ✓" if paid else "در انتظار پرداخت"
    sf = _f(28, True); sw = d.textlength(_t(st), font=sf) + 50
    d.rounded_rectangle([L, y + 4, L + sw, y + 58], radius=27, fill=(220, 245, 236) if paid else (255, 240, 214))
    d.text((L + 25, y + 10), _t(st), font=sf, fill=(16, 140, 90) if paid else (190, 120, 10))
    y += 90
    d.rounded_rectangle([L, y, R, y + 120], radius=24, fill=(255, 255, 255), outline=LINE, width=2)
    _rtext(d, R - 30, y + 22, "شماره فاکتور", _f(26), MUTED); _rtext(d, R - 30, y + 62, oid, _f(32, True), INK)
    mid = (L + R) // 2
    _rtext(d, mid + 60, y + 22, "تاریخ", _f(26), MUTED); _rtext(d, mid + 60, y + 62, jalali(datetime.now()), _f(32, True), INK)
    _rtext(d, L + 230, y + 22, "ساعت", _f(26), MUTED); _rtext(d, L + 230, y + 62, datetime.now().strftime("%H:%M").translate(FA_D), _f(32, True), INK)
    y += 150
    # service
    _rtext(d, R, y, "شرح خدمت", _f(28), MUTED); y += 45
    for ln in _wrap(d, title, _f(36, True), R - L):
        _rtext(d, R, y, ln, _f(36, True), INK); y += 52
    y += 15
    # customer info
    if fields:
        d.rounded_rectangle([L, y, R, y + 30 + 56 * len(fields)], radius=24, fill=(255, 255, 255), outline=LINE, width=2)
        yy = y + 20
        for k, v in fields:
            _rtext(d, R - 30, yy, k, _f(28), MUTED)
            vv = str(v)
            if len(vv) > 28: vv = vv[:27] + "…"
            s = _t(vv); d.text((L + 30, yy), s, font=_f(28, True), fill=INK)
            yy += 56
        y = yy + 25
    # amounts table
    y += 10
    d.rounded_rectangle([L, y, R, y + 70], radius=18, fill=NAVY)
    _rtext(d, R - 30, y + 16, "شرح", _f(30, True), (255, 255, 255)); d.text((L + 30, y + 16), _t("مبلغ (تومان)"), font=_f(30, True), fill=(255, 255, 255))
    y += 85
    for label, amt, sign in rows:
        _rtext(d, R - 30, y, label, _f(30), INK)
        s = ("-" if sign == "-" else "") + _n(amt); s = _t(s)
        d.text((L + 30, y), s, font=_f(30, True), fill=(200, 60, 60) if sign == "-" else INK)
        y += 55; d.line([(L + 20, y - 8), (R - 20, y - 8)], fill=LINE, width=2)
    y += 15
    d.rounded_rectangle([L, y, R, y + 110], radius=24, fill=TEAL)
    _rtext(d, R - 30, y + 30, "مبلغ قابل پرداخت" if not paid else "مبلغ پرداخت‌شده", _f(36, True), (255, 255, 255))
    d.text((L + 30, y + 22), _t(_n(total) + " تومان"), font=_f(46, True), fill=(255, 255, 255))
    y += 140
    if card and not paid:
        d.rounded_rectangle([L, y, R, y + 175], radius=24, fill=(255, 255, 255), outline=TEAL, width=3)
        _rtext(d, R - 30, y + 20, "واریز کارت‌به‌کارت به:", _f(28), MUTED)
        cs = str(card).translate(FA_D); cf = _f(44, True)
        d.text(((W - d.textlength(cs, font=cf)) / 2, y + 62), cs, font=cf, fill=NAVY)
        _rtext(d, (W + d.textlength(_t("به نام: " + str(owner)), font=_f(30))) / 2, y + 122, "به نام: " + str(owner), _f(30), INK)
        y += 200
        for ln in _wrap(d, "دقیقاً همین مبلغ را واریز کنید؛ رقم‌های آخر، کد شناسایی پرداخت شماست. سپس عکس رسید را در ربات بفرستید.", _f(26), R - L):
            _rtext(d, R, y, ln, _f(26), MUTED); y += 40
    if paid:
        st_im = Image.new("RGBA", (300, 300), (0, 0, 0, 0)); sd = ImageDraw.Draw(st_im)
        g = (16, 140, 90, 230)
        sd.ellipse([10, 10, 290, 290], outline=g, width=9); sd.ellipse([32, 32, 268, 268], outline=g, width=3)
        stf = _f(46, True); s1 = _t("پرداخت شد"); s2 = _t(shop)
        sd.text((150 - sd.textlength(s1, font=stf) / 2, 105), s1, font=stf, fill=g)
        sf2 = _f(24, True); sd.text((150 - sd.textlength(s2, font=sf2) / 2, 185), s2, font=sf2, fill=g)
        st_im = st_im.rotate(14, resample=Image.BICUBIC)
        im.paste(st_im, ((W - 300) // 2, y - 10), st_im); y += 300
    if note:
        y += 10
        for ln in _wrap(d, "ℹ️ " + note if False else "توضیح: " + note, _f(26), R - L):
            _rtext(d, R, y, ln, _f(26), MUTED); y += 40
    y += 30
    d.line([(L, y), (R, y)], fill=LINE, width=2); y += 25
    _rtext(d, R, y, "از اعتماد شما سپاسگزاریم 🌹" .replace(" 🌹", ""), _f(30, True), INK); y += 50
    if support:
        _rtext(d, R, y, support, _f(26), MUTED); y += 45
    y += 30
    im = im.crop((0, 0, W, min(H, y)))
    buf = io.BytesIO(); im.save(buf, "PNG", optimize=True); return buf.getvalue()

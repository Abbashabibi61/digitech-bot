"""تاریخ شمسی بدون کتابخانه‌ی جانبی."""
from datetime import datetime, date, timedelta

def g2j(gy, gm, gd):
    g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
    gy2 = gy + 1 if gm > 2 else gy
    days = 355666 + (365 * gy) + ((gy2 + 3) // 4) - ((gy2 + 99) // 100) + ((gy2 + 399) // 400) + gd + g_d_m[gm - 1]
    jy = -1595 + (33 * (days // 12053)); days %= 12053
    jy += 4 * (days // 1461); days %= 1461
    if days > 365:
        jy += (days - 1) // 365; days = (days - 1) % 365
    if days < 186: jm, jd = 1 + days // 31, 1 + days % 31
    else: jm, jd = 7 + (days - 186) // 30, 1 + (days - 186) % 30
    return jy, jm, jd

def j2g(jy, jm, jd):
    jy += 1595
    days = -355668 + (365 * jy) + ((jy // 33) * 8) + (((jy % 33) + 3) // 4) + jd + ((jm - 1) * 31 if jm < 7 else ((jm - 7) * 30) + 186)
    gy = 400 * (days // 146097); days %= 146097
    if days > 36524:
        days -= 1; gy += 100 * (days // 36524); days %= 36524
        if days >= 365: days += 1
    gy += 4 * (days // 1461); days %= 1461
    if days > 365:
        gy += (days - 1) // 365; days = (days - 1) % 365
    gd = days + 1
    sal_a = [0, 31, 29 if (gy % 4 == 0 and gy % 100 != 0) or gy % 400 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    gm = 0
    while gm < 13 and gd > sal_a[gm]:
        gd -= sal_a[gm]; gm += 1
    return gy, gm, gd

MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"]

def jnow(ts=None):
    d = datetime.fromtimestamp(ts) if ts else datetime.now()
    return g2j(d.year, d.month, d.day)

def jstr(ts):
    d = datetime.fromtimestamp(ts); y, m, dd = g2j(d.year, d.month, d.day)
    return f"{y}/{m:02d}/{dd:02d} {d:%H:%M}"

def ts_of(jy, jm, jd):
    gy, gm, gd = j2g(jy, jm, jd)
    return datetime(gy, gm, gd).timestamp()

def period(kind):
    """(شروع, پایان, عنوان) برای day / month / pmonth / year"""
    y, m, d = jnow()
    if kind == "day":
        s = ts_of(y, m, d); return s, s + 86400, f"امروز {y}/{m:02d}/{d:02d}"
    if kind == "month":
        ny, nm = (y + 1, 1) if m == 12 else (y, m + 1)
        return ts_of(y, m, 1), ts_of(ny, nm, 1), f"{MONTHS[m - 1]} {y}"
    if kind == "pmonth":
        py, pm = (y - 1, 12) if m == 1 else (y, m - 1)
        return ts_of(py, pm, 1), ts_of(y, m, 1), f"{MONTHS[pm - 1]} {py}"
    if kind == "year":
        return ts_of(y, 1, 1), ts_of(y + 1, 1, 1), f"سال {y}"
    raise ValueError(kind)

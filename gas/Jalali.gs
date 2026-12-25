// ===== تاریخ شمسی (ترجمه‌ی jdate.py) — بدون کتابخانه =====

const J_MONTHS_ = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

function jdiv_(a, b) { return Math.floor(a / b); }

function g2j_(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + (365 * gy) + jdiv_(gy2 + 3, 4) - jdiv_(gy2 + 99, 100) + jdiv_(gy2 + 399, 400) + gd + gdm[gm - 1];
  let jy = -1595 + (33 * jdiv_(days, 12053));
  days %= 12053;
  jy += 4 * jdiv_(days, 1461);
  days %= 1461;
  if (days > 365) {
    jy += jdiv_(days - 1, 365);
    days = (days - 1) % 365;
  }
  let jm, jd;
  if (days < 186) {
    jm = 1 + jdiv_(days, 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + jdiv_(days - 186, 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

function j2g_(jy, jm, jd) {
  jy += 1595;
  let days = -355668 + (365 * jy) + (jdiv_(jy, 33) * 8) + jdiv_((jy % 33) + 3, 4) + jd +
    (jm < 7 ? (jm - 1) * 31 : ((jm - 7) * 30) + 186);
  let gy = 400 * jdiv_(days, 146097);
  days %= 146097;
  if (days > 36524) {
    days -= 1;
    gy += 100 * jdiv_(days, 36524);
    days %= 36524;
    if (days >= 365) days += 1;
  }
  gy += 4 * jdiv_(days, 1461);
  days %= 1461;
  if (days > 365) {
    gy += jdiv_(days - 1, 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const salA = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  while (gm < 13 && gd > salA[gm]) {
    gd -= salA[gm];
    gm += 1;
  }
  return [gy, gm, gd];
}

function pad2_(n) { return (n < 10 ? "0" : "") + n; }

// تاریخ میلادی/ساعت به وقت تهران
function tehranParts_(date) {
  const s = Utilities.formatDate(date instanceof Date ? date : new Date(date), DT.TZ, "yyyy-MM-dd-HH-mm").split("-");
  return { y: Number(s[0]), m: Number(s[1]), d: Number(s[2]), H: Number(s[3]), M: Number(s[4]) };
}

function jalaliOf_(date) {
  const p = tehranParts_(date);
  return g2j_(p.y, p.m, p.d);
}

function jstr_(date) {
  if (!date) return "";
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return String(date);
  const p = tehranParts_(d);
  const j = g2j_(p.y, p.m, p.d);
  return j[0] + "/" + pad2_(j[1]) + "/" + pad2_(j[2]) + " " + pad2_(p.H) + ":" + pad2_(p.M);
}

function jdateKey_(date) {
  const j = jalaliOf_(date);
  return j[0] + "/" + pad2_(j[1]) + "/" + pad2_(j[2]);
}

// لحظه‌ی شروع یک روز شمسی به وقت تهران (میلی‌ثانیه)
function tsOfJalali_(jy, jm, jd) {
  const g = j2g_(jy, jm, jd);
  return Date.UTC(g[0], g[1] - 1, g[2]) - DT.TZ_OFFSET_MIN * 60000;
}

// بازه‌ی گزارش: day / month / pmonth / year
function period_(kind, now) {
  const j = jalaliOf_(now || new Date());
  const y = j[0], m = j[1], d = j[2];
  if (kind === "day") {
    const s = tsOfJalali_(y, m, d);
    return { start: s, end: s + 86400000, title: "امروز " + y + "/" + pad2_(m) + "/" + pad2_(d) };
  }
  if (kind === "month") {
    const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
    return { start: tsOfJalali_(y, m, 1), end: tsOfJalali_(ny, nm, 1), title: J_MONTHS_[m - 1] + " " + y };
  }
  if (kind === "pmonth") {
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    return { start: tsOfJalali_(py, pm, 1), end: tsOfJalali_(y, m, 1), title: J_MONTHS_[pm - 1] + " " + py };
  }
  if (kind === "year") {
    return { start: tsOfJalali_(y, 1, 1), end: tsOfJalali_(y + 1, 1, 1), title: "سال " + y };
  }
  return null;
}

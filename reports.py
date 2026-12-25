"""گزارش فروش روزانه/ماهانه/سالانه با خروجی اکسل (openpyxl) یا CSV."""
import io, csv, json
from collections import defaultdict
import jdate as J

SOLD = ("approved", "shipped", "done")
PF = {"telegram": "تلگرام", "bale": "بله", "rubika": "روبیکا"}

def fetch(q, start, end):
    return q("SELECT id, platform, service, status, amount, discount, quote, COALESCE(paid_at, created), customer, rating "
             "FROM orders WHERE status IN ('approved','shipped','done') AND COALESCE(paid_at, created)>=? AND COALESCE(paid_at, created)<? "
             "ORDER BY COALESCE(paid_at, created)", (start, end))

def build(q, kind, SERV, CATS):
    start, end, title = J.period(kind)
    rows = fetch(q, start, end)
    total = sum(r[4] or 0 for r in rows); disc = sum(r[5] or 0 for r in rows)
    by_svc, by_pf, by_cat, by_day = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    for r in rows:
        s = SERV.get(r[2], {}); amt = r[4] or 0
        for d, k in ((by_svc, s.get("title", r[2])), (by_pf, PF.get(r[1], r[1])), (by_cat, CATS.get(s.get("cat"), "سایر"))):
            d[k][0] += 1; d[k][1] += amt
        y, m, dd = J.jnow(r[7])
        key = f"{y}/{m:02d}/{dd:02d}" if kind in ("day", "month", "pmonth") else f"{J.MONTHS[m - 1]} {y}"
        by_day[key][0] += 1; by_day[key][1] += amt
    return {"title": title, "kind": kind, "rows": rows, "count": len(rows), "total": total, "discount": disc,
            "avg": total // len(rows) if rows else 0, "by_svc": sorted(by_svc.items(), key=lambda x: -x[1][1]),
            "by_pf": sorted(by_pf.items(), key=lambda x: -x[1][1]), "by_cat": sorted(by_cat.items(), key=lambda x: -x[1][1]),
            "by_day": list(by_day.items())}

def text(rep, fmt):
    t = [f"📈 گزارش فروش — {rep['title']}", "",
         f"🧾 تعداد سفارش پرداخت‌شده: {rep['count']}",
         f"💰 جمع فروش: {fmt(rep['total'])} تومان",
         f"🎁 جمع تخفیف‌ها: {fmt(rep['discount'])} تومان",
         f"📊 میانگین هر سفارش: {fmt(rep['avg'])} تومان"]
    if rep["by_pf"]:
        t += ["", "📱 به تفکیک پیام‌رسان:"] + [f"  • {k}: {v[0]} سفارش — {fmt(v[1])}" for k, v in rep["by_pf"]]
    if rep["by_svc"]:
        t += ["", "🔥 پرفروش‌ترین خدمات:"] + [f"  {i}. {k}: {v[0]} — {fmt(v[1])}" for i, (k, v) in enumerate(rep["by_svc"][:5], 1)]
    if rep["by_cat"]:
        t += ["", "🗂 به تفکیک دسته:"] + [f"  • {k}: {fmt(v[1])}" for k, v in rep["by_cat"][:6]]
    return "\n".join(t)

def excel(rep, SERV, shop):
    """بایت‌های فایل و نام فایل را برمی‌گرداند."""
    fname = f"sales_{rep['kind']}_{rep['title'].replace(' ', '_').replace('/', '-')}"
    status_fa = {"approved": "در حال انجام", "shipped": "ارسال شد", "done": "انجام شد"}
    detail = [[r[0], J.jstr(r[7]), PF.get(r[1], r[1]), SERV.get(r[2], {}).get("title", r[2]), r[8] or "",
               status_fa.get(r[3], r[3]), (r[4] or 0) + (r[5] or 0), r[5] or 0, r[4] or 0, r[9] or ""] for r in rep["rows"]]
    head = ["شماره سفارش", "تاریخ و ساعت", "پیام‌رسان", "خدمت", "مشتری", "وضعیت", "مبلغ پایه", "تخفیف", "مبلغ پرداختی (تومان)", "امتیاز"]
    try:
        from openpyxl import Workbook
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        wb = Workbook(); hf = Font(bold=True, color="FFFFFF"); fill = PatternFill("solid", fgColor="0A2540")
        tfill = PatternFill("solid", fgColor="13A89E"); thin = Side(style="thin", color="D0D7E2")
        def sheet(ws, header, data, widths):
            ws.sheet_view.rightToLeft = True
            ws.append(header)
            for c in ws[1]: c.font, c.fill, c.alignment = hf, fill, Alignment(horizontal="center", vertical="center")
            for row in data: ws.append(row)
            for i, w in enumerate(widths, 1): ws.column_dimensions[chr(64 + i)].width = w
            for row in ws.iter_rows(min_row=2):
                for c in row:
                    c.border = Border(top=thin, bottom=thin, left=thin, right=thin)
                    if isinstance(c.value, int): c.number_format = "#,##0"
            ws.freeze_panes = "A2"
        ws = wb.active; ws.title = "خلاصه"; ws.sheet_view.rightToLeft = True
        ws.append([f"گزارش فروش {shop} — {rep['title']}"]); ws["A1"].font = Font(bold=True, size=14, color="0A2540")
        ws.append([])
        for k, v in (("تعداد سفارش", rep["count"]), ("جمع فروش (تومان)", rep["total"]), ("جمع تخفیف (تومان)", rep["discount"]),
                     ("میانگین هر سفارش (تومان)", rep["avg"])):
            ws.append([k, v])
        for row in ws.iter_rows(min_row=3, max_row=6):
            row[0].font = Font(bold=True); row[1].number_format = "#,##0"; row[1].fill = tfill; row[1].font = Font(bold=True, color="FFFFFF")
        ws.column_dimensions["A"].width = 30; ws.column_dimensions["B"].width = 22
        ws.append([]); ws.append(["پیام‌رسان", "تعداد", "مبلغ"])
        for k, v in rep["by_pf"]: ws.append([k, v[0], v[1]])
        sheet(wb.create_sheet("سفارش‌ها"), head, detail, [14, 18, 11, 40, 20, 13, 14, 12, 20, 8])
        sheet(wb.create_sheet("خدمات"), ["خدمت", "تعداد", "مبلغ (تومان)"], [[k, v[0], v[1]] for k, v in rep["by_svc"]], [45, 10, 18])
        sheet(wb.create_sheet("دسته‌ها"), ["دسته", "تعداد", "مبلغ (تومان)"], [[k, v[0], v[1]] for k, v in rep["by_cat"]], [40, 10, 18])
        sheet(wb.create_sheet("روند"), ["روز/ماه", "تعداد", "مبلغ (تومان)"], [[k, v[0], v[1]] for k, v in rep["by_day"]], [18, 10, 18])
        buf = io.BytesIO(); wb.save(buf); return buf.getvalue(), fname + ".xlsx"
    except ImportError:
        buf = io.StringIO(); w = csv.writer(buf); w.writerow(head); w.writerows(detail)
        return ("\ufeff" + buf.getvalue()).encode("utf-8"), fname + ".csv"

# Regenerates digitech_gas/Services.gs from digitech_bot/services_list.py (final prices after overrides)
import json, sys, os
here = os.path.dirname(os.path.abspath(__file__))
proj = os.path.abspath(os.path.join(here, "..", ".."))
sys.path.insert(0, os.path.join(proj, "digitech_bot"))
import services_list as S
cats = [{"id": k, "title": t} for k, t in S.CATEGORIES]
out = ["// ===== فهرست خدمات کافی‌نت دیجی‌تک (ساخته‌شده خودکار از services_list.py) =====",
       "// price: null یعنی «توافقی» (مدیر بعد از بررسی قیمت می‌دهد).",
       "// fields: [عنوان، نوع] — نوع text یعنی متن، file یعنی عکس/فایل. هر عنوانی که «اختیاری» دارد دکمه‌ی «رد کردن» می‌گیرد.",
       "// قیمت‌ها را لازم نیست اینجا عوض کنید: از پنل مدیر «💰 قیمت خدمات» یا /setprice تغییر دهید.",
       "// " + getattr(S, "PRICE_REGION", ""),
       "",
       "const CATEGORIES = " + json.dumps(cats, ensure_ascii=False, indent=1) + ";",
       "",
       "const SERVICES = ["]
for s in S.SERVICES:
    d = {"id": s["id"], "cat": s["cat"], "title": s["title"], "price": s["price"],
         "fields": [[a, b] for a, b in s["fields"]]}
    for k in ("note", "eta", "keywords"):
        if s.get(k): d[k] = s[k]
    out.append("  " + json.dumps(d, ensure_ascii=False) + ",")
out.append("];")
open(os.path.join(proj, "digitech_gas", "Services.gs"), "w", encoding="utf-8").write("\n".join(out) + "\n")
print(len(S.SERVICES), "services,", len(cats), "categories")

#!/bin/sh
# Rebuild digitech_gas/AllInOne.gs from the separate .gs files
cd "$(dirname "$0")/../../digitech_gas" || exit 1
{
  echo "// ===================================================================================="
  echo "// ربات کافی‌نت آنلاین دیجی‌تک — نسخه Google Apps Script — همه‌ی فایل‌ها در یک فایل"
  echo "// فقط همین یک فایل را در Code.gs پروژه‌ی Apps Script بچسبانید (فایل‌های جدا لازم نیست)."
  echo "// ===================================================================================="
  for f in Config.gs Services.gs Jalali.gs Code.gs Cafenet.gs AdminExtra.gs Assistant.gs; do
    echo ""
    echo "// ======================== $f ========================"
    cat "$f"
  done
} > AllInOne.gs

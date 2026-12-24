#!/data/data/com.termux/files/usr/bin/bash
# اجرای همیشگی ربات دیجی‌تک: به‌روزرسانی خودکار + نصب خودکار ابزارها + اجرای دوباره اگر ربات بسته شد
cd ~
termux-wake-lock 2>/dev/null
python -c "import PIL" 2>/dev/null || pkg install -y python-pillow
pip install -q requests openpyxl arabic-reshaper "python-bidi==0.4.2" 2>/dev/null
while true; do
  curl -sL -o bot.zip https://github.com/Abbashabibi61/digitech-bot/archive/refs/heads/main.zip && unzip -oq bot.zip
  cd ~/digitech-bot-main && python bot.py
  echo "ربات بسته شد؛ ۵ ثانیه دیگر دوباره اجرا می‌شود... (برای توقف کامل: CTRL+c دوبار پشت هم)"
  cd ~; sleep 5
done

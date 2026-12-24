"""ابزارهای فوری عکس (رایگان، داخل خود ربات، بدون اینترنت خارجی)."""
import io
try:
    from PIL import Image, ImageOps, ImageFilter, ImageEnhance
    OK = True
except Exception:
    OK = False

TOOLS = {
    "std": "📐 عکس پرسنلی استاندارد ۳×۴ (۳۰۰×۴۰۰، زیر ۱۰۰ کیلوبایت)",
    "small": "🗜 کم‌حجم کردن عکس/مدرک برای سامانه‌ها (زیر ۲۰۰ کیلوبایت)",
    "scan": "📄 تبدیل عکس مدرک به اسکن تمیز",
    "enhance": "✨ بهبود خودکار نور و وضوح عکس",
}

def _open(b):
    im = Image.open(io.BytesIO(b)); im = ImageOps.exif_transpose(im)
    return im.convert("RGB")

def _jpeg(im, max_kb, min_q=35):
    for q in range(92, min_q - 1, -6):
        buf = io.BytesIO(); im.save(buf, "JPEG", quality=q, optimize=True)
        if buf.tell() <= max_kb * 1024: return buf.getvalue()
    while True:
        im = im.resize((int(im.width * 0.85), int(im.height * 0.85)), Image.LANCZOS)
        buf = io.BytesIO(); im.save(buf, "JPEG", quality=min_q, optimize=True)
        if buf.tell() <= max_kb * 1024 or im.width < 200: return buf.getvalue()

def run(tool, data):
    """(bytes, filename, توضیح) یا None"""
    if not OK: return None
    im = _open(data)
    if tool == "std":
        im = ImageOps.fit(im, (300, 400), Image.LANCZOS, centering=(0.5, 0.4))
        out = _jpeg(im, 100); return out, "photo_3x4.jpg", f"۳۰۰×۴۰۰ پیکسل — {max(1, len(out) // 1024)} کیلوبایت"
    if tool == "small":
        im.thumbnail((1600, 1600), Image.LANCZOS)
        out = _jpeg(im, 200); return out, "compressed.jpg", f"{max(1, len(out) // 1024)} کیلوبایت"
    if tool == "scan":
        g = ImageOps.grayscale(im); g.thumbnail((2000, 2000), Image.LANCZOS)
        bg = g.filter(ImageFilter.GaussianBlur(25))
        from PIL import ImageChops
        g = ImageOps.invert(ImageChops.subtract(bg, g))   # حذف سایه و یکدست کردن زمینه
        g = ImageOps.autocontrast(g, cutoff=1).point(lambda v: 255 if v > 235 else int(v * 0.9)).filter(ImageFilter.SHARPEN)
        out = _jpeg(g.convert("RGB"), 400); return out, "scan.jpg", f"اسکن سیاه‌سفید — {max(1, len(out) // 1024)} کیلوبایت"
    if tool == "enhance":
        im.thumbnail((2400, 2400), Image.LANCZOS)
        im = ImageOps.autocontrast(im, cutoff=1)
        im = ImageEnhance.Color(im).enhance(1.12); im = ImageEnhance.Sharpness(im).enhance(1.6)
        out = _jpeg(im, 900); return out, "enhanced.jpg", "نور، رنگ و وضوح بهتر شد"
    return None

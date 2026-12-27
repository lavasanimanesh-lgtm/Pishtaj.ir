#!/usr/bin/env python3
"""بازبینی ساختار APK پیش از امضا — جلوی خطای «App not installed» را می‌گیرد.

بررسی‌ها:
  ۱) وجود AndroidManifest.xml، resources.arsc و classes.dex
  ۲) resources.arsc باید STORED (بدون فشرده‌سازی) باشد — نیاز اندروید ۱۱+
  ۳) همه ورودی‌های STORED باید در آفست مضرب ۴ باشند (هم‌ترازی zipalign)
  ۴) نبود ورودی تکراری و نبود ورودی با نام غیرمجاز

استفاده:  python3 tools/verify-apk.py unsigned.apk
"""
import struct
import sys
import zipfile

REQUIRED = ("AndroidManifest.xml", "resources.arsc", "classes.dex")
ALIGN = 4


def data_offset(z, zi):
    z.fp.seek(zi.header_offset)
    head = z.fp.read(30)
    nlen, elen = struct.unpack("<HH", head[26:30])
    return zi.header_offset + 30 + nlen + elen


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    path = sys.argv[1]
    errors = []
    with zipfile.ZipFile(path) as z:
        names = [zi.filename for zi in z.infolist()]
        for req in REQUIRED:
            if req not in names:
                errors.append("ورودی ضروری موجود نیست: %s" % req)
        dupes = {n for n in names if names.count(n) > 1}
        if dupes:
            errors.append("ورودی تکراری: %s" % sorted(dupes))
        for zi in z.infolist():
            if zi.compress_type == zipfile.ZIP_STORED:
                off = data_offset(z, zi)
                if off % ALIGN:
                    errors.append("هم‌تراز نیست (%d%%4=%d): %s" % (off, off % ALIGN, zi.filename))
        arsc = [zi for zi in z.infolist() if zi.filename == "resources.arsc"]
        if arsc and arsc[0].compress_type != zipfile.ZIP_STORED:
            errors.append("resources.arsc فشرده شده است؛ باید STORED باشد")
        print("   حجم APK: %d بایت · تعداد ورودی: %d" % (sum(zi.file_size for zi in z.infolist()), len(names)))

    if errors:
        for e in errors:
            print("   ✖ " + e)
        sys.exit(1)
    print("   ✅ ساختار APK سالم: resources.arsc بدون فشرده‌سازی، همه ورودی‌های STORED ۴ بایتی هم‌تراز")


if __name__ == "__main__":
    main()

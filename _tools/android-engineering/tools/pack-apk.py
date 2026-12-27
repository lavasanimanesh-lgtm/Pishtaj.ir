#!/usr/bin/env python3
"""بسته‌بندی APK: تزریق classes.dex و هم‌ترازی ۴ بایتی (معادل zipalign).

چرا لازم است: از اندروید ۱۱ (targetSdk ≥ ۳۰) به بعد، `resources.arsc` باید
بدون فشرده‌سازی (STORED) و در آفست مضرب ۴ ذخیره شود. در غیر این صورت نصب با
خطای «App not installed» (INSTALL_PARSE_FAILED_NOT_APK) رد می‌شود.

استفاده:  python3 tools/pack-apk.py base.apk classes.dex out-unsigned.apk
"""
import struct
import sys
import zipfile

ALIGN = 4
ALIGN_EXTRA_ID = 0xD935           # Android ZIP Alignment Extra Field
STORE = {"resources.arsc"}


def aligned_info(zout, name, date_time, external_attr):
    """ZipInfo برای ورودی بدون فشرده‌سازی که داده‌اش ۴ بایتی هم‌تراز می‌شود."""
    zi = zipfile.ZipInfo(name, date_time=date_time)
    zi.compress_type = zipfile.ZIP_STORED
    zi.external_attr = external_attr
    name_len = len(name.encode("utf-8"))
    base = zout.fp.tell() + 30 + name_len      # آفست داده اگر extra خالی باشد
    pad = (ALIGN - (base % ALIGN)) % ALIGN
    if pad < ALIGN:
        pad += ALIGN                            # حداقل ۴ بایت برای هدر فیلد اضافی
    zi.extra = struct.pack("<HH", ALIGN_EXTRA_ID, pad - 4) + b"\x00" * (pad - 4)
    return zi


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    src, dex, out = sys.argv[1:4]
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(out, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename in STORE:
                zi = aligned_info(zout, item.filename, (2026, 1, 1, 0, 0, 0), item.external_attr)
            else:
                zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
                zi.compress_type = zipfile.ZIP_DEFLATED
                zi.external_attr = item.external_attr
            zout.writestr(zi, data)
        zi = zipfile.ZipInfo("classes.dex", date_time=(2026, 1, 1, 0, 0, 0))
        zi.compress_type = zipfile.ZIP_DEFLATED
        zout.writestr(zi, open(dex, "rb").read())
    print("   classes.dex injected + stored entries aligned to 4 bytes")


if __name__ == "__main__":
    main()

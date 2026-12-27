#!/usr/bin/env python3
"""تست هم‌ترازی بسته‌بندی APK — جلوی بازگشت خطای «App not installed» را می‌گیرد.

اجرا:  python3 _tools/android-engineering/tests/apk-align-test.py
بدون وابستگی بیرونی؛ در CI هم اجرا می‌شود.
"""
import pathlib
import struct
import subprocess
import sys
import tempfile
import zipfile

HERE = pathlib.Path(__file__).resolve().parent
TOOLS = HERE.parent / "tools"
PACK = TOOLS / "pack-apk.py"
VERIFY = TOOLS / "verify-apk.py"

passed = failed = 0


def ok(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print("PASS", name)
    else:
        failed += 1
        print("FAIL", name, "→", detail)


def make_base_apk(path):
    """APK مصنوعی با نام‌های نامتوازن تا هم‌ترازی محک بخورد."""
    with zipfile.ZipFile(path, "w") as z:
        zi = zipfile.ZipInfo("AndroidManifest.xml")
        zi.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(zi, b"\x03\x00\x08\x00" + b"M" * 37)
        # resources.arsc باید STORED باشد؛ با طول نام عجیب آفست را نامتوازن می‌کنیم
        zi = zipfile.ZipInfo("resources.arsc")
        zi.compress_type = zipfile.ZIP_STORED
        z.writestr(zi, b"\x02\x00\x0c\x00" + b"R" * 100)
        zi = zipfile.ZipInfo("res/drawable/x.png")
        zi.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(zi, b"\x89PNG" + b"P" * 50)


def data_offsets(path):
    out = {}
    with zipfile.ZipFile(path) as z:
        for zi in z.infolist():
            z.fp.seek(zi.header_offset)
            head = z.fp.read(30)
            nlen, elen = struct.unpack("<HH", head[26:30])
            out[zi.filename] = (zi.header_offset + 30 + nlen + elen, zi.compress_type)
    return out


def run(cmd):
    return subprocess.run([sys.executable] + cmd, capture_output=True, text=True)


with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    base = tmp / "base.apk"
    dex = tmp / "classes.dex"
    out = tmp / "unsigned.apk"
    make_base_apk(base)
    dex.write_bytes(b"dex\n035\x00" + b"D" * 200)

    # ۱) ورودی مصنوعی خودش باید نامتوازن باشد تا تست معنا داشته باشد
    offs = data_offsets(base)
    ok("ورودی خام نامتوازن است (پیش‌شرط تست)", offs["resources.arsc"][0] % 4 != 0,
       str(offs["resources.arsc"][0]))

    # ۲) verify باید روی بسته خام رد شود (classes.dex هم ندارد)
    r = run([str(VERIFY), str(base)])
    ok("verify روی APK خام (بدون classes.dex) شکست می‌خورد", r.returncode != 0, r.stdout)

    # ۳) pack-apk باید هم‌ترازی و dex را درست کند
    r = run([str(PACK), str(base), str(dex), str(out)])
    ok("pack-apk بدون خطا اجرا می‌شود", r.returncode == 0, r.stderr)

    offs = data_offsets(out)
    ok("classes.dex تزریق شده است", "classes.dex" in offs)
    ok("resources.arsc بدون فشرده‌سازی است", offs["resources.arsc"][1] == zipfile.ZIP_STORED)
    bad = {n: off % 4 for n, (off, method) in offs.items()
           if method == zipfile.ZIP_STORED and off % 4}
    ok("همه ورودی‌های STORED ۴ بایتی هم‌ترازند", not bad, str(bad))

    # ۴) verify باید بسته نهایی را تأیید کند
    r = run([str(VERIFY), str(out)])
    ok("verify بسته نهایی را تأیید می‌کند", r.returncode == 0, r.stdout + r.stderr)

    # ۵) verify باید آرکایو فشرده‌شده resources.arsc را رد کند
    bad_apk = tmp / "bad.apk"
    with zipfile.ZipFile(bad_apk, "w") as z:
        for name, method in (("AndroidManifest.xml", zipfile.ZIP_DEFLATED),
                             ("resources.arsc", zipfile.ZIP_DEFLATED),
                             ("classes.dex", zipfile.ZIP_DEFLATED)):
            zi = zipfile.ZipInfo(name)
            zi.compress_type = method
            z.writestr(zi, b"x" * 32)
    r = run([str(VERIFY), str(bad_apk)])
    ok("verify فشرده‌شدن resources.arsc را رد می‌کند", r.returncode != 0, r.stdout)

print("\n=== apk-align-test: %d PASS / %d FAIL ===" % (passed, failed))
sys.exit(1 if failed else 0)

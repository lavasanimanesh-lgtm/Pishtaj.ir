#!/usr/bin/env bash
# =====================================================================
#  ساخت APK اپلیکیشن «محاسبات مهندسی PTF» بدون Gradle و Android Studio
#  ابزارهای مورد نیاز: JDK 17، aapt2، android.jar (API 34)، smali.jar
#  (اسمبلر دالویک) و apksigner.jar
#  اجرای اولیه ابزارها:  bash fetch-tools.sh
#  سپس:                 bash build.sh
# =====================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP="$HERE/app"
TOOLCHAIN="${ANDROID_TOOLCHAIN:-/tmp/android-toolchain}"
DIST="$HERE/release"
KEYS="${PTF_KEYS:-$HERE/keys}"

VERSION_CODE="1"
VERSION_NAME="1.0.0"
MIN_SDK="21"
TARGET_SDK="34"
PKG="ir.pishtaj.engineering"

AAPT2="$TOOLCHAIN/aapt2"
ANDROID_JAR="$TOOLCHAIN/android.jar"
SMALI_JAR="$TOOLCHAIN/smali.jar"
APKSIGNER_JAR="$TOOLCHAIN/apksigner.jar"
KS="$KEYS/ptf-release.jks"
KS_PASS="ptf-engineering-2026"
KEY_ALIAS="ptf"

# --- JDK ---
if [ -z "${JAVA_HOME:-}" ] || [ ! -x "$JAVA_HOME/bin/java" ]; then
  if JAVA_HOME="$(python3 -c 'import jdk4py;print(jdk4py.JAVA_HOME)' 2>/dev/null)" && [ -x "$JAVA_HOME/bin/java" ]; then
    :
  else
    JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$(command -v java)")")")"
  fi
fi
JAVA="$JAVA_HOME/bin/java"

echo "▶ JDK: $JAVA_HOME"
for f in "$AAPT2" "$ANDROID_JAR" "$SMALI_JAR" "$APKSIGNER_JAR"; do
  [ -f "$f" ] || { echo "✖ ابزار پیدا نشد: $f — ابتدا fetch-tools.sh را اجرا کنید"; exit 1; }
done

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$DIST" "$KEYS"

echo "▶ ۱/۶ کامپایل منابع (aapt2 compile)"
"$AAPT2" compile --dir "$APP/res" -o "$WORK/res.zip"

echo "▶ ۲/۶ لینک منابع و ساخت اسکلت APK (aapt2 link)"
"$AAPT2" link \
  -o "$WORK/base.apk" \
  -I "$ANDROID_JAR" \
  --manifest "$APP/AndroidManifest.xml" \
  -R "$WORK/res.zip" \
  -A "$APP/assets" \
  --auto-add-overlay \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME"

echo "▶ ۳/۶ اسمال‌اسمبل کلاس‌ها (smali → classes.dex)"
"$JAVA" -jar "$SMALI_JAR" -o "$WORK/classes.dex" "$APP/smali"

echo "▶ ۴/۶ تزریق classes.dex در APK"
python3 - "$WORK/base.apk" "$WORK/classes.dex" "$WORK/unsigned.apk" <<'PY'
import sys, zipfile, shutil
src, dex, out = sys.argv[1], sys.argv[2], sys.argv[3]
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        data = zin.read(item.filename)
        zi = zipfile.ZipInfo(item.filename, date_time=item.date_time)
        zi.compress_type = zipfile.ZIP_STORED if item.filename == 'resources.arsc' else zipfile.ZIP_DEFLATED
        zi.external_attr = item.external_attr
        zout.writestr(zi, data)
    zi = zipfile.ZipInfo('classes.dex', date_time=(2026, 1, 1, 0, 0, 0))
    zi.compress_type = zipfile.ZIP_DEFLATED
    zout.writestr(zi, open(dex, 'rb').read())
print('   classes.dex injected')
PY

echo "▶ ۵/۶ آماده‌سازی کلید امضا"
if [ ! -f "$KS" ]; then
  "$JAVA_HOME/bin/keytool" -genkeypair -v \
    -keystore "$KS" -storetype PKCS12 \
    -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10950 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=Pishro Tajhiz Fartak, OU=Engineering Tools, O=PTF, L=Tehran, C=IR" >/dev/null
  echo "   کلید جدید ساخته شد: $KS"
else
  echo "   کلید موجود استفاده می‌شود: $KS"
fi

echo "▶ ۶/۶ امضا (APK Signature Scheme v1+v2+v3)"
OUT="$DIST/PTF-Engineering-$VERSION_NAME.apk"
"$JAVA" -jar "$APKSIGNER_JAR" sign \
  --ks "$KS" --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" \
  --ks-key-alias "$KEY_ALIAS" \
  --min-sdk-version "$MIN_SDK" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$OUT" "$WORK/unsigned.apk"

"$JAVA" -jar "$APKSIGNER_JAR" verify --print-certs "$OUT"

echo
echo "✅ APK آماده شد: $OUT"
echo "   حجم: $(du -h "$OUT" | cut -f1)"
"$AAPT2" dump badging "$OUT" | head -5

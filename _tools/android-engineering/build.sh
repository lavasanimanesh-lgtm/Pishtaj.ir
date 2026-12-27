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

VERSION_CODE="3"
VERSION_NAME="1.2.0"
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

echo "▶ ۴/۶ تزریق classes.dex + هم‌ترازی ۴ بایتی (zipalign)"
# از اندروید ۱۱ (targetSdk ≥ ۳۰) به بعد resources.arsc باید بدون فشرده‌سازی و
# در آفست مضرب ۴ باشد، وگرنه نصب با خطای «App not installed» رد می‌شود.
python3 "$HERE/tools/pack-apk.py" "$WORK/base.apk" "$WORK/classes.dex" "$WORK/unsigned.apk"

echo "▶ ۴٫۱/۶ بازبینی ساختار APK (هم‌ترازی/آرکایو)"
python3 "$HERE/tools/verify-apk.py" "$WORK/unsigned.apk"

echo "▶ ۵/۶ بررسی کلید امضا"
# ساخت بی‌صداِ کلید جدید خطرناک است: امضای اپ تغییر می‌کند و آپدیت روی نسخه نصب‌شده
# رد می‌شود («App not installed»). پس اگر کلید نبود، به‌جای ساخت خودکار متوقف می‌شویم.
if [ ! -f "$KS" ]; then
  if [ "${PTF_ALLOW_NEW_KEY:-0}" != "1" ]; then
    echo "✖ کلید امضا پیدا نشد: $KS"
    echo "  ساخت کلید جدید، امضای اپ را عوض می‌کند و نصب روی نسخه قبلی را می‌شکند."
    echo "  ۱) کلید پشتیبان (ptf-release.jks) را در این مسیر بگذارید، یا"
    echo "  ۲) اگر این نخستین ساخت است: PTF_ALLOW_NEW_KEY=1 bash build.sh"
    exit 1
  fi
  "$JAVA_HOME/bin/keytool" -genkeypair -v \
    -keystore "$KS" -storetype PKCS12 \
    -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 -validity 10950 \
    -storepass "$KS_PASS" -keypass "$KS_PASS" \
    -dname "CN=Pishro Tajhiz Fartak, OU=Engineering Tools, O=PTF, L=Tehran, C=IR" >/dev/null
  echo "   ⚠️  کلید جدید ساخته شد (نخستین ساخت): $KS"
  echo "   ⚠️  همین فایل را جای امن پشتیبان بگیرید؛ بدون آن آپدیت‌های بعدی نصب نمی‌شوند."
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

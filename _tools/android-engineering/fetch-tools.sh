#!/usr/bin/env bash
# =====================================================================
#  آماده‌سازی زنجیره ابزار ساخت APK (بدون Android Studio / Gradle / SDK Manager)
#  همه اجزا از منابع مجاز (npm، PyPI، GitHub) گرفته می‌شوند:
#   • JDK 17  → پکیج PyPI ‏jdk4py
#   • aapt2   → پکیج npm ‏aaptjs3
#   • apksigner.jar → پکیج npm ‏@postar/apktool-node
#   • smali.jar (اسمبلر دالویک) → مخزن GitHub ‏burnsra/android_tools
#   • android.jar (API 34) → مخزن GitHub ‏Sable/android-platforms
# =====================================================================
set -euo pipefail

TOOLCHAIN="${ANDROID_TOOLCHAIN:-/tmp/android-toolchain}"
WORKDIR="${TOOLCHAIN}-src"
mkdir -p "$TOOLCHAIN" "$WORKDIR"

echo "▶ ۱/۵ نصب JDK 17 (PyPI: jdk4py)"
python3 -m pip install --break-system-packages --quiet "jdk4py==17.0.9.2" 2>/dev/null \
  || python3 -m pip install --quiet "jdk4py==17.0.9.2"
JAVA_HOME_PATH="$(python3 -c 'import jdk4py;print(jdk4py.JAVA_HOME)')"
echo "   JDK: $JAVA_HOME_PATH"

echo "▶ ۲/۵ دریافت aapt2 و apksigner (npm)"
cd "$WORKDIR"
[ -f package.json ] || npm init -y >/dev/null 2>&1
npm install --no-audit --no-fund --silent aaptjs3 @postar/apktool-node >/dev/null
cp node_modules/aaptjs3/bin/x64/linux/aapt2 "$TOOLCHAIN/aapt2"
chmod +x "$TOOLCHAIN/aapt2"
cp node_modules/@postar/apktool-node/lib/apksigner.jar "$TOOLCHAIN/apksigner.jar"

echo "▶ ۳/۵ دریافت smali.jar (اسمبلر دالکیک) از GitHub"
if [ ! -f "$TOOLCHAIN/smali.jar" ]; then
  rm -rf "$WORKDIR/android_tools"
  git clone --depth 1 --filter=blob:none --no-checkout \
    https://github.com/burnsra/android_tools.git "$WORKDIR/android_tools" >/dev/null 2>&1
  ( cd "$WORKDIR/android_tools" && git sparse-checkout init --cone >/dev/null 2>&1 \
    && git sparse-checkout set bin >/dev/null 2>&1 && git checkout >/dev/null 2>&1 )
  cp "$WORKDIR/android_tools/bin/smali-1.3.3.jar" "$TOOLCHAIN/smali.jar"
fi

echo "▶ ۴/۵ دریافت android.jar (API 34) از GitHub"
if [ ! -f "$TOOLCHAIN/android.jar" ]; then
  rm -rf "$WORKDIR/platforms"
  git clone --depth 1 --filter=blob:none --no-checkout \
    https://github.com/Sable/android-platforms.git "$WORKDIR/platforms" >/dev/null 2>&1
  ( cd "$WORKDIR/platforms" && git sparse-checkout init --cone >/dev/null 2>&1 \
    && git sparse-checkout set android-34 >/dev/null 2>&1 && git checkout >/dev/null 2>&1 )
  cp "$WORKDIR/platforms/android-34/android.jar" "$TOOLCHAIN/android.jar"
fi

echo "▶ ۵/۵ بررسی"
"$JAVA_HOME_PATH/bin/java" -version 2>&1 | head -1
"$TOOLCHAIN/aapt2" version
ls -la "$TOOLCHAIN"
echo "✅ زنجیره ابزار در $TOOLCHAIN آماده است."

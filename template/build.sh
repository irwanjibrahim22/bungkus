#!/usr/bin/env bash
# Membina semula assets/template.apk (tidak ditandatangani). Perlu JDK 17+, Python 3 dan Android SDK:
#   sdkmanager "platforms;android-36" "build-tools;36.0.0"
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Tetapkan ANDROID_HOME kepada lokasi Android SDK}"
BT="$ANDROID_HOME/build-tools/36.0.0"
JAR="$ANDROID_HOME/platforms/android-36/android.jar"
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT

mkdir -p "$OUT/classes" "$OUT/dex"
javac -nowarn --release 11 -encoding UTF-8 -cp "$JAR" -d "$OUT/classes" $(find src -name '*.java')
"$BT/d8" --release --min-api 24 --lib "$JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
"$BT/aapt2" compile --no-crunch --dir res -o "$OUT/res.zip"
"$BT/aapt2" link -I "$JAR" --manifest AndroidManifest.xml -A assets \
  -o "$OUT/template.apk" "$OUT/res.zip"
(cd "$OUT/dex" && python3 -c 'import zipfile;zipfile.ZipFile("../template.apk","a",zipfile.ZIP_DEFLATED).write("classes.dex")')
cp "$OUT/template.apk" ../assets/template.apk
"$BT/aapt2" dump badging ../assets/template.apk | head -4

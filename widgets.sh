#!/usr/bin/env bash
# Looks for what has no room in Android's home-screen widgets, on a phone or an emulator (docs/android/widgets.md#版面检查).
# Builds first, then waits for one to be connected (ANDROID_SERIAL says which of several); about 5 minutes.
# What is wrong is listed, each with a picture by its number in target/widgets.
set -euo pipefail

cd "$(dirname "$0")"
out=$PWD/target/widgets
adb=$ANDROID_HOME/platform-tools/adb
app=cn.juniexd.nexttodo.layout
[[ -d apps/android/capacitor-cordova-android-plugins ]] || (cd apps/web && pnpm exec cap sync android)
# Gradle has exited before an emulator has to be there: the two together take a lot of memory.
(cd apps/android && ./gradlew --no-daemon --quiet :app:assembleLayout :app:assembleLayoutAndroidTest)
echo "构建好了，等手机或模拟器连上"
"$adb" wait-for-device shell 'until [ "$(getprop sys.boot_completed)" = 1 ]; do sleep 1; done'
rm -rf "$out"
mkdir -p "$out"
# An app of its own, taken off again: the one on the device stays as it is.
trap '"$adb" uninstall "$app.test"; "$adb" uninstall "$app"' EXIT
for apk in layout/app-layout androidTest/layout/app-layout-androidTest; do
  "$adb" install -r -t "apps/android/app/build/outputs/apk/$apk.apk"
done
"$adb" shell am instrument -w "$app.test/androidx.test.runner.AndroidJUnitRunner" > "$out/run.log"
"$adb" exec-out run-as "$app" tar -cf - -C files/layout . | tar -xf - -C "$out"
[[ -s $out/seen.txt ]] || { cat "$out/run.log"; exit 1; }
echo "看了 $(<"$out/seen.txt") 处"
[[ ! -s $out/wrong.txt ]] || { cat "$out/wrong.txt"; echo "截图在 $out"; exit 1; }

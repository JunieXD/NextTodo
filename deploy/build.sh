#!/usr/bin/env bash
# Builds a release of NextTodo on a Mac (docs/deploy.md#构建发布), into two directories:
#
#   target/deploy           what the server image holds: static Linux server binaries for amd64 and
#                           arm64, the web app, under its `/app/` the apps' updates, and under `/cli/`
#                           the command line
#   target/release-assets   what is downloaded: the Android APK, the iOS IPA and SideStore's source for
#                           it, the HarmonyOS HAP and its version, the macOS dmgs for Apple silicon and Intel, the Windows setup and
#                           portable app, the Linux AppImage, deb and rpm (deb and rpm for ARM too), the command line for macOS,
#                           Linux and Windows, the
#                           server for Linux without Docker, and the apps' updates for local mode
#
# The apps are signed with keys given in the environment, never in the repository:
# NEXTTODO_KEYSTORE and NEXTTODO_KEYSTORE_PASSWORD (docs/android.md#构建和签名),
# TAURI_SIGNING_PRIVATE_KEY (the key's file) and TAURI_SIGNING_PRIVATE_KEY_PASSWORD (docs/desktop.md#更新),
# which signs the server's archives too, for servers upgrading from the release's mirror
# (docs/design/updates.md#下载源). The iOS app
# is not: SideStore signs it on the phone (docs/ios.md#构建和发布); nor the HarmonyOS app, which the user's
# sideloading tool signs (docs/harmonyos.md#构建和发布).
set -euo pipefail

cd "$(dirname "$0")/.."
# Untracked files count whatever git is set to show; git failing stops this.
changes=$(git status --porcelain --untracked-files=normal)
if [[ -n $changes ]]; then
  echo "工作区有未提交的改动，先提交再构建" >&2
  exit 1
fi
# What is built, should another session commit here meanwhile.
commit=$(git rev-parse HEAD)
# Built whole before, as before asking to release it, and both directories still there: taken as it is by release.sh
# and deploy.sh.
if [[ -f target/deploy/commit && $(<target/deploy/commit) == "$commit" && -f target/release-assets/SHA256SUMS ]]; then
  echo "这个提交已经构建过，直接用 target/deploy 和 target/release-assets"
  exit
fi
for key in NEXTTODO_KEYSTORE NEXTTODO_KEYSTORE_PASSWORD TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD; do
  if [[ -z ${!key:-} ]]; then
    echo "缺少环境变量 ${key}：App 要用它签名" >&2
    exit 1
  fi
done
if ! docker info > /dev/null 2>&1; then
  echo "Docker 没有运行：Linux 版要在 Docker 里编译（docs/desktop.md#构建）" >&2
  exit 1
fi
# Each step's start, so that the log shows where the time goes; from the lanes below too.
exec 3>&1
step() { echo "[$(date +%H:%M:%S)] $*" >&3; }
step 依赖
pnpm install --frozen-lockfile
# Before the flags below, which would have the checks build everything again. Not again on a commit they
# passed on before asking to release (`./check.sh release`).
if [[ ! -f target/checked || $(<target/checked) != "$commit" ]]; then
  step 检查
  ./check.sh
fi
version=$(<deploy/version).$(git rev-list --count "$commit")
# cargo-xwin builds the Windows app with clang-cl and llvm-rc, which Homebrew's llvm has but does not
# put on the PATH.
PATH="$(brew --prefix llvm)/bin:$PATH"
# The web app is built below for all; the command line the desktop app carries, and on macOS the Dock's
# plug-in, for each.
tauri="{\"version\":\"$version\",\"build\":{\"beforeBuildCommand\":\"./cli.sh && ./dock-tile.sh\"}}"
# Panic messages carry the paths of the sources: the ones on the build machine, which name its user
# and disks, become neutral ones. For ARM, without LLVM's machine outliner: it keeps the machine code of the whole program in
# memory, 6.5 GB for the macOS app rather than 3, and finds next to nothing to do at our opt-level. cargo-xwin and
# cargo-zigbuild add their own flags to these.
export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo --remap-path-prefix=$(rustc --print sysroot)=/rustc --remap-path-prefix=$PWD=/nexttodo -C llvm-args=-enable-machine-outliner=never"
# The command line, which says this version (`nexttodo --version`).
export NEXTTODO_VERSION=$version

step 网页
(cd apps/web && pnpm exec tsc && pnpm exec vite build)
# The apps carry this build of the web app, as it is before compressing it for the server.
(cd apps/web && pnpm exec cap sync)
# A plugin change counts towards the native version only once its sync is committed
# (docs/android.md#更新); otherwise old apps would load web builds that need it.
synced=$(git status --porcelain -- apps/android)
if [[ -n $synced ]]; then
  echo "cap sync android 改了 apps/android 下的文件，先提交再构建，原生版本才算得对：" >&2
  echo "$synced" >&2
  exit 1
fi

# The programs, in three lanes at once: most of a build is one program optimized as a whole, two minutes on one core. What each
# takes of the memory, and who waits as it gets tight: docs/deploy.md#构建的三条线.
linux() {
  # On the web app built here: building it again would rewrite it under the other lanes.
  export NEXTTODO_WEB_BUILT=1
  # One after the other: both would not fit in Docker's 2 GB.
  step "Linux x86_64"
  apps/desktop/linux.sh --config "$tauri"
  step "Linux ARM"
  ARCH=arm64 apps/desktop/linux.sh --config "$tauri"
  step "Linux 完成"
}
# The desktop app is a workspace of its own; what this lane builds of the other goes to a directory of its own, for in
# target/ its cargo and the other lane's would wait for each other.
apart=$PWD/target/apart
computers() {
  export NEXTTODO_CLI_TARGET=$apart
  step "服务端 amd64"
  cargo zigbuild --release --locked -p nexttodo-server --target x86_64-unknown-linux-musl --target-dir "$apart"
  step "macOS（Apple 芯片）"
  # CI keeps the dmg script from laying out the window in Finder, which needs a desktop session.
  (cd apps/desktop && CI=true pnpm tauri build --bundles app,dmg --config "$tauri")
  step "macOS（Intel）"
  (cd apps/desktop && CI=true pnpm tauri build --target x86_64-apple-darwin --bundles app,dmg --config "$tauri")
  step Windows
  (cd apps/desktop && pnpm tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis --config "$tauri")
  step "macOS、Windows 完成"
}
phones() {
  step Android
  # A release build keeps no Gradle daemon alive after it: left idling, one holds gigabytes for hours.
  (cd apps/android && ./gradlew --no-daemon --quiet assembleRelease)
  step iOS
  apps/ios/build.sh
  step 鸿蒙
  apps/harmony/build.sh
  step "服务端 arm64 和 Linux 的命令行"
  cargo zigbuild --release --locked -p nexttodo-server --target aarch64-unknown-linux-musl
  # The desktop builds make those for macOS and Windows.
  for arch in x86_64 aarch64; do
    cargo zigbuild --release --locked -p nexttodo-cli --target "$arch-unknown-linux-musl"
  done
  step "手机完成"
}
# What each prints is in target/<lane>.log. One that fails ends this script, which stops the others however it ends (Ctrl+C
# too), rather than leave them running beside the next try; `docker run` passes the signal on to the container.
lanes=(linux computers phones)
pids=()
watching=''
# Sends signal `$1` to lane `$2` and all it started: by who started whom, for Gradle puts what it starts in a process group of its own.
signal() {
  local all=("$2") i pid
  for ((i = 0; i < ${#all[@]}; i++)); do
    for pid in $(pgrep -P "${all[$i]}"); do all+=("$pid"); done
  done
  kill "-$1" "${all[@]}" 2> /dev/null || true
}
# As the Mac's memory gets tight, by the system's own word (1: it isn't), the phones' lane stops where it is, until it no longer is
# or the computers' is done: at worst they are built one after the other, as they were before there were lanes.
guard() {
  local held=''
  while sleep 2 && kill -0 "${pids[2]}" 2> /dev/null; do
    if (( $(sysctl -n kern.memorystatus_vm_pressure_level) > 1 )) && kill -0 "${pids[1]}" 2> /dev/null; then
      [[ -n $held ]] || step "内存紧张，手机的先停一停"
      held=1
      # Each time: what it was just starting, too.
      signal STOP "${pids[2]}"
    elif [[ -n $held ]]; then
      held=''
      signal CONT "${pids[2]}"
      step "手机的接着构建"
    fi
  done
}
stop() {
  # The first signal alone: another, as a second lane fails, would break this off.
  trap '' INT TERM
  kill "$watching" 2> /dev/null || true
  local pid i code
  # One stopped by `guard` hears of it once it goes on.
  for pid in "${pids[@]}"; do signal TERM "$pid"; signal CONT "$pid"; done
  for i in "${!pids[@]}"; do
    code=0
    wait "${pids[$i]}" || code=$?
    # 143: stopped here.
    if (( code != 0 && code != 143 )); then
      tail -20 "target/${lanes[$i]}.log" >&2
      echo "构建失败，完整输出在 target/${lanes[$i]}.log" >&2
    fi
  done
}
trap stop EXIT
trap "trap '' INT TERM; exit 130" INT
trap "trap '' INT TERM; exit 143" TERM
for lane in "${lanes[@]}"; do
  (
    trap '(( $? == 0 )) || kill -TERM $$' EXIT
    trap - INT TERM
    "$lane"
  ) > "target/$lane.log" 2>&1 &
  pids+=($!)
done
guard &
watching=$!
for pid in "${pids[@]}"; do wait "$pid"; done
trap - EXIT INT TERM
wait "$watching"

step 打包
# Adds files to the web app, which the apps above must have taken as it is.
(cd apps/web && node scripts/compress.js)
stage=target/deploy
assets=target/release-assets
rm -rf "$stage" "$assets"
mkdir -p "$stage" "$assets"
cp deploy/Dockerfile "$stage/"
cp "$apart/x86_64-unknown-linux-musl/release/nexttodo-server" "$stage/nexttodo-server-amd64"
cp target/aarch64-unknown-linux-musl/release/nexttodo-server "$stage/nexttodo-server-arm64"
cp -R apps/web/dist "$stage/web"

# The apps' updates, under `/app/` next to the web app's `web.json` (docs/design/updates.md).
app=$stage/web/app
apk=apps/android/app/build/outputs/apk/release/app-release.apk
cp "$apk" "$app/NextTodo.apk"
jq -n --argjson native "$(jq .native apps/web/dist/app/web.json)" --arg version "$version" \
  '{native: $native, versionName: $version, url: "app/NextTodo.apk"}' > "$app/android.json"
bundle=apps/desktop/src-tauri/target/release/bundle
intel=apps/desktop/src-tauri/target/x86_64-apple-darwin/release/bundle
windows=apps/desktop/src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/NextTodo_${version}_x64-setup.exe
portable=$PWD/target/portable.zip
linux=apps/desktop/src-tauri/target/linux-amd64/NextTodo_${version}_amd64
rpm=apps/desktop/src-tauri/target/linux-amd64/NextTodo-${version}-1.x86_64.rpm
arm_deb=apps/desktop/src-tauri/target/linux-arm64/NextTodo_${version}_arm64.deb
arm_rpm=apps/desktop/src-tauri/target/linux-arm64/NextTodo-${version}-1.aarch64.rpm
# Signs file `$1` with the update key, as Tauri signs what it bundles, the signature left beside it; what follows goes to `tauri signer
# sign`. The key by its file: signing takes TAURI_SIGNING_PRIVATE_KEY for the key itself.
sign() { (cd apps/desktop && env -u TAURI_SIGNING_PRIVATE_KEY pnpm -s tauri signer sign -f "$TAURI_SIGNING_PRIVATE_KEY" "${@:2}" "$1" > /dev/null); }
apps/desktop/portable.sh "$portable"
sign "$portable" --app-version "$version"
cp "$bundle/macos/NextTodo.app.tar.gz" "$app/"
cp "$intel/macos/NextTodo.app.tar.gz" "$app/NextTodo-x64.app.tar.gz"
cp "$windows" "$app/NextTodo-setup.exe"
# Each read on its own line, where set -e stops at a missing signature; inside jq's arguments it
# would not. The downloads are relative to desktop.json: the app resolves them against its server.
mac_signature=$(cat "$bundle/macos/NextTodo.app.tar.gz.sig")
intel_signature=$(cat "$intel/macos/NextTodo.app.tar.gz.sig")
windows_signature=$(cat "$windows.sig")
jq -n --arg version "$version" --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg mac "$mac_signature" --arg intel "$intel_signature" --arg windows "$windows_signature" \
  '{version: $version, pub_date: $date, platforms: {
    "darwin-aarch64": {signature: $mac, url: "NextTodo.app.tar.gz"},
    "darwin-x86_64": {signature: $intel, url: "NextTodo-x64.app.tar.gz"},
    "windows-x86_64": {signature: $windows, url: "NextTodo-setup.exe"}
  }}' > "$app/desktop.json"

# Without the version in their names, so that `releases/latest/download/<name>` always finds them.
cp "$apk" "$assets/NextTodo-android.apk"
cp apps/ios/build/NextTodo.ipa "$assets/NextTodo-ios.ipa"
cp apps/harmony/build/NextTodo-harmony.hap "$assets/NextTodo-harmony.hap"
# What the HarmonyOS app checks the latest release for (docs/harmonyos.md#更新).
jq -n --arg version "$version" --argjson code "${version##*.}" '{version: $version, versionCode: $code}' > "$assets/harmony.json"
cp "$bundle/dmg/NextTodo_${version}_aarch64.dmg" "$assets/NextTodo-macos-arm64.dmg"
cp "$intel/dmg/NextTodo_${version}_x64.dmg" "$assets/NextTodo-macos-x64.dmg"
cp "$windows" "$assets/NextTodo-windows-x64-setup.exe"
cp "$portable" "$assets/NextTodo-windows-x64-portable.zip"
cp "$linux.AppImage" "$assets/NextTodo-linux-x64.AppImage"
cp "$linux.deb" "$assets/NextTodo-linux-x64.deb"
cp "$rpm" "$assets/NextTodo-linux-x64.rpm"
cp "$arm_deb" "$assets/NextTodo-linux-arm64.deb"
cp "$arm_rpm" "$assets/NextTodo-linux-arm64.rpm"
cp "$apart/aarch64-apple-darwin/release/nexttodo" "$assets/nexttodo-macos-arm64"
cp "$apart/x86_64-apple-darwin/release/nexttodo" "$assets/nexttodo-macos-x64"
cp target/x86_64-unknown-linux-musl/release/nexttodo "$assets/nexttodo-linux-x64"
cp target/aarch64-unknown-linux-musl/release/nexttodo "$assets/nexttodo-linux-arm64"
cp "$apart/x86_64-pc-windows-msvc/release/nexttodo.exe" "$assets/nexttodo-windows-x64.exe"
# The server hands out the same, for agents to install the version it runs (docs/design/agent-setup.md).
mkdir "$stage/web/cli"
for cli in nexttodo-macos-arm64 nexttodo-macos-x64 nexttodo-linux-x64 nexttodo-linux-arm64 nexttodo-windows-x64.exe; do
  cp "$assets/$cli" "$stage/web/cli/"
done
# The same updates for the apps in local mode, which take the manifests from the latest release
# (docs/local.md#更新): their downloads named in full, in this release, so that a manifest never
# points into another one.
release=https://github.com/JunieXD/NextTodo/releases/download/v$version
cp "$bundle/macos/NextTodo.app.tar.gz" "$assets/"
cp "$intel/macos/NextTodo.app.tar.gz" "$assets/NextTodo-x64.app.tar.gz"
jq --arg url "$release/NextTodo-android.apk" '.url = $url' "$app/android.json" > "$assets/android.json"
# Linux and the portable Windows app only here: the server's image leaves their bundles out, about 200 MB together (docs/design/updates.md).
portable_signature=$(cat "$portable.sig")
appimage_signature=$(cat "$linux.AppImage.sig")
deb_signature=$(cat "$linux.deb.sig")
rpm_signature=$(cat "$rpm.sig")
arm_deb_signature=$(cat "$arm_deb.sig")
arm_rpm_signature=$(cat "$arm_rpm.sig")
jq --arg mac "$release/NextTodo.app.tar.gz" --arg intel "$release/NextTodo-x64.app.tar.gz" --arg windows "$release/NextTodo-windows-x64-setup.exe" \
  --arg portable "$release/NextTodo-windows-x64-portable.zip" --arg portable_signature "$portable_signature" \
  --arg appimage "$release/NextTodo-linux-x64.AppImage" --arg appimage_signature "$appimage_signature" \
  --arg deb "$release/NextTodo-linux-x64.deb" --arg deb_signature "$deb_signature" \
  --arg rpm "$release/NextTodo-linux-x64.rpm" --arg rpm_signature "$rpm_signature" \
  --arg arm_deb "$release/NextTodo-linux-arm64.deb" --arg arm_deb_signature "$arm_deb_signature" \
  --arg arm_rpm "$release/NextTodo-linux-arm64.rpm" --arg arm_rpm_signature "$arm_rpm_signature" \
  '.platforms["darwin-aarch64"].url = $mac | .platforms["darwin-x86_64"].url = $intel | .platforms["windows-x86_64"].url = $windows
   | .platforms["windows-x86_64-portable"] = {signature: $portable_signature, url: $portable}
   | .platforms["linux-x86_64-appimage"] = {signature: $appimage_signature, url: $appimage}
   | .platforms["linux-x86_64-deb"] = {signature: $deb_signature, url: $deb}
   | .platforms["linux-x86_64-rpm"] = {signature: $rpm_signature, url: $rpm}
   | .platforms["linux-aarch64-deb"] = {signature: $arm_deb_signature, url: $arm_deb}
   | .platforms["linux-aarch64-rpm"] = {signature: $arm_rpm_signature, url: $arm_rpm}' "$app/desktop.json" > "$assets/desktop.json"
# SideStore's source for the iOS app, which it also checks for updates (docs/ios.md#更新): this version
# alone, its download named in full. The permissions are read from the app, as SideStore refuses one
# whose permissions differ from its source's.
plist=apps/ios/build/release/NextTodo.xcarchive/Products/Applications/App.app/Info.plist
jq -n --arg version "$version" --arg build "${version##*.}" --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --arg url "$release/NextTodo-ios.ipa" --argjson size "$(stat -f %z "$assets/NextTodo-ios.ipa")" \
  --argjson privacy "$(plutil -convert json -o - "$plist" | jq 'with_entries(select(.key | endswith("UsageDescription")))')" \
  --argjson entitlements "$(plutil -convert json -o - apps/ios/App/Group.entitlements | jq keys)" \
  '{name: "NextTodo", identifier: "cn.juniexd.nexttodo.source",
    sourceURL: "https://github.com/JunieXD/NextTodo/releases/latest/download/sidestore.json",
    website: "https://juniexd.github.io/NextTodo/", tintColor: "#2E8E6C",
    apps: [{name: "NextTodo", bundleIdentifier: "cn.juniexd.nexttodo", developerName: "JunieXD",
      subtitle: "理清先后，专注当下", localizedDescription: "以先后关系为核心的待办：事项之间可以设依赖，随时告诉你现在能做什么。",
      iconURL: "https://raw.githubusercontent.com/JunieXD/NextTodo/main/apps/web/public/icon-maskable-512.png",
      tintColor: "#2E8E6C", category: "utilities",
      versions: [{version: $version, buildVersion: $build, date: $date, downloadURL: $url, size: $size, minOSVersion: "16.0"}],
      appPermissions: {entitlements: $entitlements, privacy: $privacy}}],
    news: []}' > "$assets/sidestore.json"
# The server without Docker (docs/deploy.md#不用-docker): what the image holds, under `nexttodo/`; owned by
# root, without macOS's extended attributes, which GNU tar warns of. Signed with the update key, as a
# server upgrading from the release's mirror checks it.
server_tarball() {
  local archive=$PWD/$assets/nexttodo-server-linux-$2.tar.gz
  COPYFILE_DISABLE=1 tar -czf "$archive" -C "$stage" --no-xattrs --uid 0 --gid 0 --uname root --gname root \
    -s ",^nexttodo-server-$1\$,nexttodo/nexttodo-server," -s ",^web,nexttodo/web," "nexttodo-server-$1" web
  sign "$archive"
}
server_tarball amd64 x64
server_tarball arm64 arm64
(cd "$assets" && shasum -a 256 NextTodo* nexttodo-* > SHA256SUMS)
# Last, once all of it is built: the next run takes it as it is for this commit, unless it was built from
# something else.
changes=$(git status --porcelain --untracked-files=normal)
if [[ $(git rev-parse HEAD) != "$commit" || -n $changes ]]; then
  echo "构建时有了新的提交或改动，构建出的不一定是 ${commit}，重新构建" >&2
  exit 1
fi
echo "$commit" > "$stage/commit"
step "已构建 NextTodo ${version}：${stage}、$assets"

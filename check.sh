#!/usr/bin/env bash
# Runs every check, as before each commit (AGENTS.md#开发效率): the Rust workspace, the TypeScript
# types made from it, the web app, the package plugins are made with, the desktop app's shell, a Cargo
# workspace of its own, the Android app's native part, the links into the docs and between the site's
# pages, a few rules a script can tell, and the release script against stand-ins. They don't depend on one another and run at once; the output of those that fail is shown.
# Then what the Rust and web tests worked out of the same random cases is compared, the sync's random tests run
# against the server the Rust check built (docs/random-tests.md), and the web app's pages looked over for what has no room.
set -euo pipefail

cd "$(dirname "$0")"
# `./check.sh release`, before asking to release: on a clean tree, with the packages deploy/build.sh installs,
# the app page built as well, and the commit they pass on goes to target/checked, which deploy/build.sh doesn't check again. Not on every
# run: installing rewrites node_modules under what other sessions are running.
checks=(rust web plugin desktop android links rules release)
# After them, one at a time: what they made is compared, and the server they built tried.
steps=(random_same random_sync layout)
commit=
case "$*" in
  "") ;;
  release)
    # Untracked files count whatever git is set to show; git failing stops this.
    changes=$(git status --porcelain --untracked-files=normal)
    if [[ -n $changes ]]; then
      echo "工作区有未提交的改动，先提交再检查" >&2
      exit 1
    fi
    commit=$(git rev-parse HEAD)
    pnpm install --frozen-lockfile
    steps+=(app_page)
    # Where only what is written changed since the commit they last passed on, as when the changelogs are given their
    # version, only what that can break: the links, the examples in the plugin guide, the two changelogs.
    if [[ -f target/checked ]] && git diff --quiet "$(<target/checked)" HEAD -- . ':(exclude,glob)*.md' ':(exclude,glob)docs/**/*.md' \
      ':(exclude,glob)apps/site/**/*.md' ':!docs/images' ':!deploy/version'; then
      checks=(links plugin changelog)
      steps=()
    fi
    ;;
  *)
    echo "用法：./check.sh [release]" >&2
    exit 2
    ;;
esac
# One at a time in this tree: two at once take 10 GB, and wait for each other's builds all the same. The lock goes with this script,
# none of what it starts holding it.
mkdir -p target
exec 9> target/check.lock
python3 -I -c 'import fcntl; fcntl.flock(9, fcntl.LOCK_EX | fcntl.LOCK_NB)' 2> /dev/null || {
  echo "这个目录里还有一个检查在跑，等它完" >&2
  python3 -I -c 'import fcntl; fcntl.flock(9, fcntl.LOCK_EX)'
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/random"

rust() {
  cargo fmt --check
  # With the server's features too, which only the desktop and Android apps turn on.
  cargo clippy --locked --all-features --all-targets -- -D warnings
  # And each crate that ships as it is built on its own (deploy/build.sh, apps/desktop/cli.sh, the
  # phones' builds), where code that only a feature uses is left out with it.
  for crate in server cli android ios harmony; do
    cargo clippy --locked -p nexttodo-$crate -- -D warnings
  done
  # The server built for the browser, with LLVM's clang for SQLite, as apps/web/scripts/wasm.sh builds it.
  local llvm
  llvm=$(brew --prefix llvm)
  CC_wasm32_unknown_unknown=$llvm/bin/clang AR_wasm32_unknown_unknown=$llvm/bin/llvm-ar \
    cargo clippy --locked --target wasm32-unknown-unknown -p nexttodo-web -- -D warnings
  # And the check tool of @nexttodo/plugin, as packages/plugin/scripts/wasm.sh builds it.
  cargo clippy --locked --target wasm32-unknown-unknown -p nexttodo-plugin-check -- -D warnings
  # The types go to a directory of their own, to be compared with the repository's: stale ones and
  # ones left behind by a type removed both show.
  # So do the random cases, which the web app's tests read too.
  # The server, for the sync's random tests below, taken as soon as it is built: target/ is shared with other
  # sessions, which may build another into it while the tests run, cargo locking it only while building.
  TS_RS_EXPORT_DIR=$tmp/types RANDOM_INPUT_DIR=$tmp/random-input RANDOM_OUTPUT_DIR=$tmp/random cargo test --locked --all-features --no-run
  cp target/debug/nexttodo-server "$tmp/nexttodo-server"
  TS_RS_EXPORT_DIR=$tmp/types RANDOM_INPUT_DIR=$tmp/random-input RANDOM_OUTPUT_DIR=$tmp/random cargo test --locked --all-features
  if ! diff -r "$tmp/types" apps/web/src/api/types; then
    echo "apps/web/src/api/types 和 Rust 的类型不一致，删掉它后在 apps/web 运行 pnpm gen，再提交" >&2
    return 1
  fi
  if ! diff -rq "$tmp/random-input" fixtures/random; then
    echo "fixtures/random 和生成随机用例的代码不一致，运行一次 cargo test 重新生成，再提交" >&2
    return 1
  fi
}

web() {
  cd apps/web
  # What the app page's worker imports, which the repository leaves out.
  [[ -d src/browser/wasm ]] || scripts/wasm.sh
  RANDOM_OUTPUT_DIR=$tmp/random pnpm check
}

plugin() {
  cd packages/plugin
  pnpm check
}

desktop() {
  # The installer's template is Tauri CLI's own, changed (docs/desktop.md#windows-上的安装): taken anew with each CLI.
  local cli
  cli=$(sed -n 's/.*"@tauri-apps\/cli": "\(.*\)".*/\1/p' apps/desktop/package.json)
  if ! grep -qF "the template of Tauri CLI $cli," apps/desktop/src-tauri/windows/installer.nsi; then
    echo "apps/desktop/src-tauri/windows/installer.nsi 不是 Tauri CLI $cli 的模板，按 docs/desktop.md#windows-上的安装 重新取一份" >&2
    return 1
  fi
  # The server inside the app is built from this workspace's own Cargo.lock: a crate updated in one lockfile
  # alone ships a fix to some platforms and not the others. Where cargo could pick the same version for
  # the server's dependencies, both must have picked it.
  python3 -I - Cargo.lock apps/desktop/src-tauri/Cargo.lock <<'EOF'
import re, sys

def server(path):
    pkgs, versions = {}, {}
    for block in open(path).read().split("[[package]]")[1:]:
        name, version = (re.search(rf'^{k} = "(.+)"', block, re.M)[1] for k in ("name", "version"))
        deps = re.search(r"^dependencies = \[(.*?)\]", block, re.M | re.S)
        pkgs[name, version] = re.findall(r'"([^"]+)"', deps[1]) if deps else []
        versions.setdefault(name, []).append(version)
    seen, todo = set(), [("nexttodo-server", versions["nexttodo-server"][0])]
    while todo:
        p = todo.pop()
        if p not in seen:
            seen.add(p)
            for n, *v in (d.split(" ") for d in pkgs[p]):
                todo.append((n, v[0] if v else versions[n][0]))
    return seen

def compatible(a, b):
    # As cargo's ranges go: 1.2.3 and 1.4.0 are, 0.2.3 and 0.4.0 aren't.
    a, b = a.split("."), b.split(".")
    i = next((i for i, x in enumerate(a) if x != "0"), len(a) - 1)
    return a[: i + 1] == b[: i + 1]

root, desktop = server(sys.argv[1]), server(sys.argv[2])
apart = sorted(f"{n}：{a} 和 {b}" for n, a in root for m, b in desktop if n == m and a != b and compatible(a, b))
if apart:
    sys.exit("Cargo.lock 和 apps/desktop/src-tauri/Cargo.lock 给服务端用的版本不同，在旧的一边运行 cargo update -p <名字> --precise <新版本>：\n" + "\n".join(apart))
EOF
  # The shell builds only with the web app, built below, and the command line it carries in place.
  [[ -e apps/desktop/src-tauri/binaries/nexttodo-$(rustc --print host-tuple) ]] || apps/desktop/cli.sh
  cd apps/desktop/src-tauri
  cargo fmt --check
  cargo clippy --locked --all-targets -- -D warnings
  cargo test --locked
}

android() {
  # Gradle needs what Capacitor makes from the web app (built below), which the repository leaves out.
  [[ -d apps/android/capacitor-cordova-android-plugins ]] || (cd apps/web && pnpm exec cap sync android)
  # Lint, without the native library it doesn't read (task `rust`): the Rust check has that code. No
  # Gradle daemon is kept, as in deploy/build.sh.
  cd apps/android
  ./gradlew --no-daemon --quiet :app:lintDebug -x rust
}

changelog() {
  cd apps/web && pnpm exec vitest run src/changelog.test.ts
}

rules() {
  # Scripts are started by name, which without the bit fails: for those of the release, only on its day.
  local f hashes bad=0
  for f in $(git ls-files '*.sh' .githooks); do
    if [[ ! -x $f ]]; then
      echo "$f 没有可执行位：chmod +x $f"
      bad=1
    fi
  done
  # Another use of hashes is the user's to decide (AGENTS.md#先问用户): the ones there are (docs/design.md#哈希用途) stay in these files.
  hashes=$(git grep -lE 'sha[12]::|Sha(1|256|512)\b|\bmd5\b|blake[23]|DefaultHasher|subtle\.digest|createHash|xxhash|MessageDigest|CryptoKit' -- \
    '*.rs' '*.ts' '*.tsx' '*.js' '*.mjs' '*.kt' '*.swift' '*.ets' ':!crates/server/tests' | grep -vxE 'crates/server/src/(auth|drive/s3|github|hooks|upgrade)\.rs' || true)
  if [[ -n $hashes ]]; then
    echo "新的哈希用途要先问用户，同意后写进 docs/design.md#哈希用途 和 check.sh："
    echo "$hashes"
    bad=1
  fi
  # WebView2 makes a window of the system's for each element marked with it, and a few dozen hold the app up (docs/desktop.md#窗口和图标).
  if git grep -nE 'app-region *:' -- apps/web packages; then
    echo "不用 app-region：Windows 上会让窗口卡住，拖动见 apps/web/src/title-bar.ts"
    bad=1
  fi
  # A device that syncs through a drive leaves out what it doesn't know of a newer one's changes, unless their format is newer too
  # (docs/local.md): with what changes are made of other than in the last release, it is another. But for `plugin.patch`, which goes there
  # as the `plugin.set` it comes to (`Done::ops`).
  local last op=apps/web/src/api/types/Op.schema.json format=crates/server/src/drive/commit.rs
  local shape='del(.. | .description?) | del(."$defs".Edit) | del(.oneOf[] | select(.properties.op.const == "plugin.patch"))'
  last=$(git describe --tags --abbrev=0 --match 'v*' 2> /dev/null || true)
  if [[ -n $last && $(git show "$last:$format" | grep 'const FORMAT') == "$(grep 'const FORMAT' $format)" ]] &&
    ! diff <(git show "$last:$op" | jq -S "$shape") <(jq -S "$shape" $op) > /dev/null; then
    echo "改动的结构（$op）和 $last 不同，网盘提交的格式也要加一版：$format 的 FORMAT，写进 docs/local.md"
    bad=1
  fi
  # And its commits are told apart by what is new in them: what isn't told would be read by older devices as if it were not there.
  if [[ -n $last ]]; then
    python3 -I - "$last" "$format" <<'EOF' || bad=1
import io, pathlib, re, subprocess, sys, tarfile

last, commit = sys.argv[1:]
types = "apps/web/src/api/types"
# Not in the drive: what sets a plugin's data by its changes goes there as `plugin.set`, and `rev` is each device's own (docs/design/plugins/data.md).
apart = {("Op plugin.patch", '"plugin.patch"'), ("PluginData", "rev"), ("PluginData", "patch")}

def parts(files):
    "The fields and values of each type changes are made of, an operation being one for itself."
    found, todo = {}, ["Op", "Effect"]
    while todo:
        name = todo.pop()
        if name in found or name not in files:
            continue
        text = re.sub(r"/\*.*?\*/", "", files[name], flags=re.S)
        todo += re.findall(r'from "\./(\w+)\.js"', text)
        body = text.split("export type", 1)[1]
        for one in re.split(r'(?=\{ "op": )', body) if name == "Op" else [body]:
            op = re.match(r'\{ "op": "(.+?)"', one)
            found[f"Op {op[1]}" if op else name] = set(re.findall(r'"[^"]+"|\w+(?=\??: )', one))
    return found

archive = subprocess.run(["git", "archive", last, types], check=True, capture_output=True).stdout
with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
    then = parts({pathlib.Path(f.name).stem: tar.extractfile(f).read().decode() for f in tar if f.name.endswith(".ts")})
now = parts({f.stem: f.read_text() for f in pathlib.Path(types).glob("*.ts")})
told = re.search(r"const ADDED:.*?;\n", pathlib.Path(commit).read_text(), re.S)[0]
new = {(t, m) for t in now if t in then or t.startswith("Op ") for m in now[t] - then.get(t, set()) if t in then or m == f'"{t[3:]}"'}
missing = sorted(f"{t}：{m}" for t, m in new - apart if (f":{m}" if m[0] == '"' else f'"{m}":') not in told)
if missing:
    print(f"改动里比 {last} 多了这些，{commit} 的 ADDED 认不出来，旧版本的设备会当作没有，照读不误：", *missing, sep="\n")
    sys.exit(1)
EOF
  fi
  return $bad
}

links() {
  # Not the Android app's native part: a change there raises its native version (docs/android.md#更新),
  # so its links are put right with the next change it has anyway, which .githooks/pre-commit checks.
  node docs/links.mjs -- . ':!apps/android' ':!apps/web/capacitor.config.ts'
  node apps/site/links.mjs
}

# For the desktop app's shell and the Android app, which carry it: once, before they run at once.
[[ -d apps/web/dist ]] || (cd apps/web && pnpm exec vite build)

# Cargo never clears what it built for an earlier Cargo.lock, feature set or command, nor the incremental
# state of a crate built so no longer: on 2026-12-13 target/debug had grown to 418 GB. What was not built
# again for a while goes, built again when wanted: incremental state after 3 days, a crate's build or a
# build script's run after 21. Under the locks cargo builds under, those a cargo holds passed over; not
# at all while a cargo runs, which may be running tests it built long ago and holds no lock for.
python3 -I - target target/apart apps/desktop/src-tauri/target <<'EOF'
import fcntl, re, shutil, subprocess, sys, time
from pathlib import Path

def old(p, days):
    return time.time() - p.stat().st_mtime > days * 86400

held = []
for target in map(Path, sys.argv[1:]):
    for lock in [*target.glob("*/.cargo-build-lock"), *target.glob("*/*/.cargo-build-lock")]:
        f = lock.open()
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            held.append((lock.parent, f))
        except BlockingIOError:
            f.close()
found = subprocess.run(["pgrep", "-qx", "cargo"])
if found.returncode != 1:
    found.check_returncode()
    sys.exit()
for profile, _ in held:
    for d in profile.glob("incremental/*"):
        if d.is_dir() and old(d, 3):
            shutil.rmtree(d)
    # build/<crate>/<hash>, as cargo lays it out since 1.100; not what an older one left.
    for unit in profile.glob("build/*/*"):
        if re.fullmatch("[0-9a-f]{16}", unit.name) and unit.is_dir() and all(old(p, 21) for p in [unit, *unit.glob("*/invoked.timestamp")]):
            shutil.rmtree(unit)
EOF

# Each check in a process group of its own: interrupted, all stop with what they started.
set -m
# What the release must keep however its steps end, which only a release would show otherwise.
release() {
  deploy/release.test.sh
}

pids=()
stop() {
  kill -TERM -- "${pids[@]/#/-}" 2>/dev/null || true
  wait
  exit 130
}
trap stop INT TERM
for check in "${checks[@]}"; do
  "$check" > "$tmp/$check.log" 2>&1 9>&- &
  pids+=($!)
done
failed=0
for i in "${!checks[@]}"; do
  if ! wait "${pids[$i]}"; then
    echo "==== ${checks[$i]} 没通过 ====" >&2
    cat "$tmp/${checks[$i]}.log" >&2
    failed=1
  fi
done
random_same() {
  ./random.sh compare "$tmp/random" || { echo "用例在 fixtures/random"; return 1; }
}
random_sync() {
  cd apps/web && SYNC_SERVER=$tmp/nexttodo-server pnpm exec vitest run src/sync/random.test.ts
}
# Twenty seconds, where the web app, or what it is built with, changed since it last passed: a file gone shows as its folder changing.
layout() {
  local app=(apps/web/{index.html,package.json,vite.config.ts,src} pnpm-lock.yaml) newer
  # With one of these gone, `find` fails.
  if [[ -e target/layout.passed ]] && newer=$(find "${app[@]}" -newer target/layout.passed -print -quit) && [[ -z $newer ]]; then return; fi
  # As of now: what changes while it looks counts as changed after it.
  touch "$tmp/layout"
  ./layout.sh pages "$tmp/nexttodo-server"
  cp -p "$tmp/layout" target/layout.passed
}
# Before a release, the app page too, as deploy/site.sh --app builds it once the release is out, where a failure
# (the server's WASM grown past what is precached) would show too late. After the others: it rewrites that WASM,
# which the web app's type check reads.
app_page() {
  apps/web/scripts/wasm.sh && cd apps/web && pnpm exec vite build --mode app
}
# In the background as well and waited for: under `set -m` one in the foreground has a process group of its own, which
# Ctrl+C reaches instead of this script and its `stop`, and the step's failure could go unseen.
for step in "${steps[@]}"; do
  (( !failed )) || break
  "$step" > "$tmp/$step.log" 2>&1 9>&- &
  pids=($!)
  if ! wait "$!"; then
    echo "==== $step 没通过 ====" >&2
    cat "$tmp/$step.log" >&2
    failed=1
  fi
done
if (( !failed )) && [[ -n $commit ]]; then
  changes=$(git status --porcelain --untracked-files=normal)
  if [[ -n $changes || $(git rev-parse HEAD) != "$commit" ]]; then
    echo "检查时有了新的提交或改动，检查的不一定是 ${commit}，在最终的提交上重跑 ./check.sh release" >&2
    exit 1
  fi
  mkdir -p target
  echo "$commit" > target/checked
fi
exit $failed

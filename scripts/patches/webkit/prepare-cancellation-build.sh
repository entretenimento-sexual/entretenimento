#!/usr/bin/env bash
# An official source check and an opt-in experimental WPE source build.
# Never downloads or replaces the official Playwright browser executable.
set -euo pipefail
umask 077
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
PATCH="$ROOT/scripts/patches/webkit/document-replacement-cancellation.patch"
OUT="$ROOT/artifacts/webkit-cancellation-source-build"
WK='db897909f7c31d9b38793374c66427b6a4cb3dd3'
PW='54c711571a37de525377e6f3d3608c3e029b1829'
BOOTSTRAP_BLOB='f713c6fa093a1f45956c84844d50635376923b75'
LAUNCHER_BLOB='f4f0f4ce940fc78c9f62c56e9edd4c57ed501e1f'
CORE='Source/WebCore/loader/cache'
mkdir -p "$OUT"
MODE="${1:-check}"
[[ "$#" -le 1 && ( "$MODE" == check || "$MODE" == build ) ]] || {
  echo 'Usage: prepare-cancellation-build.sh [check|build]' >&2; exit 2;
}
for cmd in git curl sha256sum; do command -v "$cmd" >/dev/null; done
fetch_blob() {
  local url="$1" dest="$2" expected="$3"
  mkdir -p "$(dirname -- "$dest")"
  curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 \
    --retry 2 --connect-timeout 30 --max-time 180 --output "$dest" "$url"
  [[ "$(git hash-object "$dest")" == "$expected" ]] || {
    echo "Source blob identity mismatch: $dest" >&2; exit 1;
  }
}
verify_three_sources() {
  local source="$1"
  [[ "$(git hash-object "$source/$CORE/CachedResource.cpp")" == 7d44ae6f8d42a4949529097b1b4940447657bdfd ]]
  [[ "$(git hash-object "$source/$CORE/CachedResource.h")" == afc29b13731d1b4b705caea239df6563b0add977 ]]
  [[ "$(git hash-object "$source/$CORE/CachedResourceLoader.cpp")" == b78b91913be6fd14efc7621e251bb5adab05c315 ]]
}
# The partial fixture tests the real Git patch parser after the official
# Playwright changes to the same files. No browser binaries are involved.
check_sources() {
  local work
  work="$(mktemp -d)"
  (
    trap 'rm -rf -- "$work"' EXIT
    local source="$work/source"
    mkdir -p "$source"
    git -C "$source" init -q
    fetch_blob "https://raw.githubusercontent.com/WebKit/WebKit/$WK/$CORE/CachedResource.cpp" \
      "$source/$CORE/CachedResource.cpp" 7d44ae6f8d42a4949529097b1b4940447657bdfd
    fetch_blob "https://raw.githubusercontent.com/WebKit/WebKit/$WK/$CORE/CachedResource.h" \
      "$source/$CORE/CachedResource.h" afc29b13731d1b4b705caea239df6563b0add977
    fetch_blob "https://raw.githubusercontent.com/WebKit/WebKit/$WK/$CORE/CachedResourceLoader.cpp" \
      "$source/$CORE/CachedResourceLoader.cpp" b78b91913be6fd14efc7621e251bb5adab05c315
    fetch_blob "https://raw.githubusercontent.com/microsoft/playwright/$PW/browser_patches/webkit/patches/bootstrap.diff" \
      "$work/bootstrap.diff" "$BOOTSTRAP_BLOB"
    verify_three_sources "$source"
    local includes=("--include=$CORE/CachedResource.cpp" "--include=$CORE/CachedResource.h" "--include=$CORE/CachedResourceLoader.cpp")
    git -C "$source" apply --check "${includes[@]}" "$work/bootstrap.diff"
    git -C "$source" apply "${includes[@]}" "$work/bootstrap.diff"
    git -C "$source" apply --check "$PATCH"
    git -C "$source" apply "$PATCH"
    git -C "$source" apply --reverse --check "$PATCH"
    {
      printf 'stage=source-check-passed\nwebkit=%s\nplaywright=%s\nbootstrap_blob=%s\n' "$WK" "$PW" "$BOOTSTRAP_BLOB"
      sha256sum "$PATCH"
      for file in CachedResource.cpp CachedResource.h CachedResourceLoader.cpp; do
        printf 'patched_blob %s %s\n' "$file" "$(git hash-object "$source/$CORE/$file")"
      done
    } > "$OUT/source-check.txt"
    cat "$OUT/source-check.txt"
  )
}
check_sources
if [[ "$MODE" == check ]]; then exit 0; fi

# Build is deliberately restricted to a dedicated, provisioned Linux x64 host.
# The checkout is disposable and is never the application's working tree.
[[ "${WEBKIT_P3_BUILD_HOST_ACK:-}" == 1 && "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]] || {
  echo 'Build requires an explicitly provisioned Linux x64 WPE host.' >&2; exit 2;
}
: "${WEBKIT_P3_SOURCE_REPOSITORY:?Path to a trusted local WebKit Git repository with the pinned object}"
: "${WEBKIT_P3_BUILD_ROOT:?Dedicated build storage root}"
: "${CHAT_BROWSER_PLAYWRIGHT:?Absolute path to the installed Playwright 1.56.1 index.mjs}"
[[ "$WEBKIT_P3_SOURCE_REPOSITORY" == /* && "$WEBKIT_P3_BUILD_ROOT" == /* && "$CHAT_BROWSER_PLAYWRIGHT" == /* ]]
[[ -d "$WEBKIT_P3_BUILD_ROOT" && -f "$CHAT_BROWSER_PLAYWRIGHT" ]]
for cmd in perl cmake ninja node tar; do command -v "$cmd" >/dev/null; done
git -C "$WEBKIT_P3_SOURCE_REPOSITORY" cat-file -e "$WK^{commit}"
available_kib="$(df -Pk "$WEBKIT_P3_BUILD_ROOT" | awk 'NR==2 {print $4}')"
[[ "$available_kib" =~ ^[0-9]+$ && "$available_kib" -ge 62914560 ]] || {
  echo 'Dedicated build volume requires at least 60 GiB free (conservative precondition, not a sizing guarantee).' >&2; exit 2;
}
WORK="$(mktemp -d "$WEBKIT_P3_BUILD_ROOT/webkit-p3.XXXXXXXX")"
SOURCE="$WORK/checkout"
printf 'stage=build-started\nworkspace=%s\n' "$WORK" > "$OUT/build-status.txt"
# Local object source is operator-provisioned; do not change its branch.
git -C "$WEBKIT_P3_SOURCE_REPOSITORY" worktree add --detach "$SOURCE" "$WK"
[[ "$(git -C "$SOURCE" rev-parse HEAD)" == "$WK" ]]
[[ -z "$(git -C "$SOURCE" status --porcelain --untracked-files=all)" ]]
verify_three_sources "$SOURCE"
fetch_blob "https://raw.githubusercontent.com/microsoft/playwright/$PW/browser_patches/webkit/patches/bootstrap.diff" \
  "$WORK/bootstrap.diff" "$BOOTSTRAP_BLOB"
fetch_blob "https://raw.githubusercontent.com/microsoft/playwright/$PW/browser_patches/webkit/pw_run.sh" \
  "$WORK/pw_run.sh" "$LAUNCHER_BLOB"
chmod 0700 "$WORK/pw_run.sh"
git -C "$SOURCE" apply --check "$WORK/bootstrap.diff"
git -C "$SOURCE" apply "$WORK/bootstrap.diff"
git -C "$SOURCE" apply --check "$PATCH"
git -C "$SOURCE" apply "$PATCH"
git -C "$SOURCE" apply --reverse --check "$PATCH"
# SDK/toolchain installation is outside this script. The host must already
# satisfy the pinned WebKit port's dependency checks. No sudo or auto-install.
(
  cd "$SOURCE"
  Tools/Scripts/build-webkit --wpe --release --cmakeargs="-DENABLE_MINIBROWSER=ON"
) 2>&1 | tee "$OUT/build.log"
PRODUCT="$SOURCE/WebKitBuild/WPE/Release"
[[ -x "$PRODUCT/bin/MiniBrowser" && -d "$PRODUCT/lib" ]]
{
  printf 'stage=compiled\nwebkit=%s\nplaywright=%s\nbootstrap_blob=%s\n' "$WK" "$PW" "$BOOTSTRAP_BLOB"
  uname -a
  cmake --version
  ninja --version
  sha256sum "$PATCH" "$WORK/bootstrap.diff" "$WORK/pw_run.sh" "$PRODUCT/bin/MiniBrowser"
  (cd "$PRODUCT" && find bin lib -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum)
} > "$OUT/build-manifest.txt"
# Official launcher expects the checkout in WORK/checkout. Do not copy it
# into Playwright's cache or let any test fall back to the official browser.
export WK_CHECKOUT_PATH="$SOURCE"
export WEBKIT_P3_EXECUTABLE="$WORK/pw_run.sh"
cd "$ROOT"
node scripts/tests/webkit-cancellation-fix-acceptance.mjs
printf 'stage=isolated-acceptance-passed\nworkspace=%s\n' "$WORK" > "$OUT/build-status.txt"

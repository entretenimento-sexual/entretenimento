#!/usr/bin/env bash
# Optional candidate-only test. Invoke after the original strict WPE acceptance.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${GITHUB_REF:-}" = refs/heads/main
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
: "${RUNNER_TEMP:?}" "${GITHUB_WORKSPACE:?}"
source="$RUNNER_TEMP/webkit-source"
runtime="$source/.p3-runtime"
out="$GITHUB_WORKSPACE/artifacts/webkit-hosted-build/sdk-attribution"
mkdir -p "$out"
test -x "$runtime/node"
test -x "$runtime/pw_run.legacy.sh"
test -x "$source/WebKitBuild/WPE/Release/bin/MiniBrowser"
test -s "$GITHUB_WORKSPACE/artifacts/webkit-cancellation-fix-acceptance/acceptance.json"
test -s "$GITHUB_WORKSPACE/artifacts/webkit-cancellation-fix-acceptance/screenshot-control.json"
node -e 'const a=require(process.argv[1]),s=require(process.argv[2]),assert=require("node:assert/strict"); assert.equal(a.valid,true); assert.equal(a.cells.length,15); assert.equal(s.valid,true); assert.equal(s.backend,"explicit_legacy_api"); assert.equal(s.shots.length,2)' "$GITHUB_WORKSPACE/artifacts/webkit-cancellation-fix-acceptance/acceptance.json" "$GITHUB_WORKSPACE/artifacts/webkit-cancellation-fix-acceptance/screenshot-control.json"
cd "$GITHUB_WORKSPACE"
cp scripts/tests/webkit-sdk-transport-attribution.mjs scripts/tests/chat-integrated-browser-metrics.mjs "$runtime/"
export P3_BUNDLE_PATH="$runtime/firebase-client.mjs"
node --input-type=module <<'JS'
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({entryPoints:['scripts/tests/firebase-webchannel-probe-client.mjs'],bundle:true,write:false,platform:'browser',format:'esm',target:'es2022'});
writeFileSync(process.env.P3_BUNDLE_PATH,bundle.outputFiles[0].text);
JS
sha256sum "$P3_BUNDLE_PATH" "$runtime/webkit-sdk-transport-attribution.mjs" "$runtime/pw_run.legacy.sh" > "$out/inputs.sha256"
cat > "$runtime/run-sdk-attribution.sh" <<'SDK'
set -euo pipefail
cd /app/webkit/.p3-runtime
export CI=true GITHUB_ACTIONS=true GCLOUD_PROJECT=demo-firebase-webchannel-probe
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:19099 FIRESTORE_EMULATOR_HOST=127.0.0.1:18080
export WK_CHECKOUT_PATH=/app/webkit
export WEBKIT_P3_EXECUTABLE=/app/webkit/.p3-runtime/pw_run.legacy.sh
export WEBKIT_P3_CLIENT_BUNDLE=/app/webkit/.p3-runtime/firebase-client.mjs
export CHAT_BROWSER_PLAYWRIGHT=/app/webkit/.p3-runtime/node_modules/playwright/index.mjs
product=/app/webkit/WebKitBuild/Release
export LD_LIBRARY_PATH="$product/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export WEBKIT_INJECTED_BUNDLE_PATH="$product/lib"
test "$product/bin/MiniBrowser" -ef /app/webkit/WebKitBuild/WPE/Release/bin/MiniBrowser
./node --check webkit-sdk-transport-attribution.mjs
exec ./node webkit-sdk-transport-attribution.mjs "$1"
SDK
cat > "$runtime/host-sdk-attribution.sh" <<'HOST'
set -euo pipefail
test "${FIREBASE_AUTH_EMULATOR_HOST:-}" = 127.0.0.1:19099
test "${FIRESTORE_EMULATOR_HOST:-}" = 127.0.0.1:18080
test "${GCLOUD_PROJECT:-${GCP_PROJECT:-}}" = demo-firebase-webchannel-probe
cd "$(dirname "$0")/.."
exec dbus-run-session -- bash -c '
  set -euo pipefail
  gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress
  exec Tools/Scripts/webkit-flatpak --wpe --release --command /usr/bin/bash /app/webkit/.p3-runtime/run-sdk-attribution.sh "$1"
' bash "$1"
HOST
bash -n "$runtime/run-sdk-attribution.sh"
bash -n "$runtime/host-sdk-attribution.sh"
export GCLOUD_PROJECT=demo-firebase-webchannel-probe
rc=0
for mode in abrupt drain-disable; do
  mkdir -p "$out/$mode"
  # Both modes use new disposable emulators, not state carried from the other cell.
  evidence="$runtime/artifacts/webkit-sdk-transport/evidence.json"
  rm -f "$evidence"
  if npx --no-install firebase emulators:exec --config firebase.webchannel-probe.json --only auth,firestore --project demo-firebase-webchannel-probe "bash '$runtime/host-sdk-attribution.sh' '$mode'" 2>&1 | tee "$out/$mode/emulator.log"; then
    status=0
  else
    status=1
    rc=1
  fi
  printf 'execution_status=%s\n' "$status" > "$out/$mode/status.txt"
  if [[ -s "$evidence" ]]; then
    cp "$evidence" "$out/$mode/evidence.json"
    if ! node -e 'const a=require(process.argv[1]),assert=require("node:assert/strict"); assert.equal(a.mode,process.argv[2]); assert.equal(a.runnerKind,"preserved-native-wpe"); assert.equal(a.passed,true); assert.deepEqual(a.pageErrors,[]); assert.deepEqual(a.nativeErrors,[]); assert.equal(a.blockedExternal,0); assert.equal(a.controls.denied,true)' "$out/$mode/evidence.json" "$mode"; then rc=1; fi
  else
    echo 'Missing candidate evidence' >&2
    rc=1
  fi
done
exit "$rc"

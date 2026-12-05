#!/usr/bin/env bash
# Run the unchanged functional gates with only the browser launch transport changed.
set -euo pipefail
test "${GITHUB_ACTIONS:-}" = true
test "${GITHUB_REF:-}" = refs/heads/main
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${GITHUB_WORKFLOW:-}" = 'WebKit Cancellation Source Build'
: "${RUNNER_TEMP:?}" "${GITHUB_WORKSPACE:?}"
scope="${1:-both}"
case "$scope" in
  both) modes=(chat migration);;
  chat) modes=(chat);;
  *) echo 'Invalid integrated candidate scope' >&2; exit 1;;
esac
source="$RUNNER_TEMP/webkit-source"
runtime="$source/.p3-runtime"
out="$GITHUB_WORKSPACE/artifacts/webkit-hosted-build/integrated-candidate"
mkdir -p "$out"
printf 'scope=%s\n' "$scope" > "$out/scope.txt"
cd "$GITHUB_WORKSPACE"
test -x "$runtime/node"
test -x "$runtime/pw_run.legacy.sh"
test -x "$source/WebKitBuild/WPE/Release/bin/MiniBrowser"
# Admission requires the actual same-run SDK proof, not just successful checkout.
node -e 'const a=require(process.argv[1]),b=require(process.argv[2]),assert=require("node:assert/strict"); for(const [x,m] of [[a,"abrupt"],[b,"drain-disable"]]) {assert.equal(x.mode,m);assert.equal(x.runnerKind,"preserved-native-wpe");assert.equal(x.passed,true);assert.deepEqual(x.pageErrors,[]);assert.deepEqual(x.nativeErrors,[]);assert.equal(x.controls.denied,true)} assert.equal(a.clientBundleSha256,b.clientBundleSha256)' "$GITHUB_WORKSPACE/artifacts/webkit-hosted-build/sdk-attribution/abrupt/evidence.json" "$GITHUB_WORKSPACE/artifacts/webkit-hosted-build/sdk-attribution/drain-disable/evidence.json"
sha256sum "$source/WebKitBuild/WPE/Release/bin/MiniBrowser" "$runtime/pw_run.legacy.sh" scripts/tests/chat-integrated-browser.e2e.mjs > "$out/identity.sha256"
node --test scripts/tests/chat-integrated-browser-metrics.test.mjs
node scripts/tests/chat-integrated-browser-prepare.mjs
npm run rules:build
npm run rules:check
npm run functions:build
cp scripts/tests/webkit-p3-browser-server.mjs "$runtime/"
cat > "$runtime/run-integrated-browser-server.sh" <<'SDK'
set -euo pipefail
cd /app/webkit/.p3-runtime
export WK_CHECKOUT_PATH=/app/webkit
export WEBKIT_P3_EXECUTABLE=/app/webkit/.p3-runtime/pw_run.legacy.sh
export CHAT_BROWSER_PLAYWRIGHT=/app/webkit/.p3-runtime/node_modules/playwright/index.mjs
product=/app/webkit/WebKitBuild/Release
export LD_LIBRARY_PATH="$product/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export WEBKIT_INJECTED_BUNDLE_PATH="$product/lib"
# Browser process lifecycle and native stderr only; no protocol payloads.
export DEBUG=pw:browser
test "$product/bin/MiniBrowser" -ef /app/webkit/WebKitBuild/WPE/Release/bin/MiniBrowser
exec ./node webkit-p3-browser-server.mjs serve /app/webkit/.p3-runtime/integrated-endpoint /app/webkit/.p3-runtime/integrated-stop
SDK
bash -n "$runtime/run-integrated-browser-server.sh"
export CHAT_BROWSER_PLAYWRIGHT="$runtime/node_modules/playwright/index.mjs"
export CHAT_BROWSER_ENGINE=webkit CHAT_BROWSER_CHANNEL='' CHAT_BROWSER_CSS_CANDIDATE=false
export CHAT_BROWSER_P3_ENDPOINT_FILE="$runtime/integrated-endpoint"
export GCLOUD_PROJECT=demo-entretenimento-media-e2e
stop="$runtime/integrated-stop"
pid=''
observer_pid=''
observer_stop=''
finish_observation() {
  if [[ -n "$observer_pid" ]]; then
    touch "$observer_stop"
    local observer_rc=0
    wait "$observer_pid" || observer_rc=$?
    observer_pid=''
    return "$observer_rc"
  fi
}
cleanup() {
  if [[ -n "$pid" ]]; then
    touch "$stop"
    for ((i=0;i<120;i++)); do
      if ! kill -0 "$pid" 2>/dev/null; then break; fi
      sleep 0.25
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -TERM "$pid" 2>/dev/null || true
      wait "$pid" || true
      pid=''
      rm -f "$CHAT_BROWSER_P3_ENDPOINT_FILE" "$stop"
      return 1
    fi
    local rc=0
    wait "$pid" || rc=$?
    pid=''
    rm -f "$CHAT_BROWSER_P3_ENDPOINT_FILE" "$stop"
    return "$rc"
  fi
}
trap 'rc=$?; trap - EXIT; cleanup || rc=1; finish_observation || rc=1; exit "$rc"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
rc=0
for mode in "${modes[@]}"; do
  export CHAT_BROWSER_ARTIFACTS="$out/$mode"
  mkdir -p "$CHAT_BROWSER_ARTIFACTS"
  rm -f "$CHAT_BROWSER_P3_ENDPOINT_FILE" "$stop"
  observer_stop="$runtime/integrated-observer-stop"
  rm -f "$observer_stop"
  python3 scripts/tests/webkit-p3-native-process-observation.py "$CHAT_BROWSER_ARTIFACTS" "$observer_stop" &
  observer_pid=$!
  (
    cd "$source"
    exec timeout --signal=TERM --kill-after=10s 40m dbus-run-session -- bash -c '
      set -euo pipefail
      gdbus call --session --dest org.a11y.Bus --object-path /org/a11y/bus --method org.a11y.Bus.GetAddress
      exec Tools/Scripts/webkit-flatpak --wpe --release --command /usr/bin/bash /app/webkit/.p3-runtime/run-integrated-browser-server.sh
    '
  ) > "$CHAT_BROWSER_ARTIFACTS/native-server.log" 2>&1 &
  pid=$!
  for ((i=0;i<120;i++)); do
    if [[ -s "$CHAT_BROWSER_P3_ENDPOINT_FILE" ]]; then break; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.5
  done
  if [[ ! -s "$CHAT_BROWSER_P3_ENDPOINT_FILE" ]]; then
    echo 'Native server did not publish endpoint' >&2
    cleanup || true
    finish_observation || true
    rc=1
    continue
  fi
  if ! node scripts/tests/webkit-p3-browser-server.mjs verify "$CHAT_BROWSER_P3_ENDPOINT_FILE" 2>&1 | tee "$CHAT_BROWSER_ARTIFACTS/remote-control.log"; then
    echo 'Remote protocol calibration failed' >&2
    cleanup || true
    finish_observation || true
    rc=1
    continue
  fi
  if [[ "$mode" == migration ]]; then
    export CHAT_BROWSER_MIGRATION_ONLY=true
  else
    export CHAT_BROWSER_MIGRATION_ONLY=false
  fi
  # Separate emulator lifecycle for each cell; no state or reused browser context.
  if npx --no-install firebase emulators:exec --config firebase.chat-browser-ci.json --only auth,firestore,storage,functions,database --project demo-entretenimento-media-e2e "node scripts/tests/chat-integrated-browser.e2e.mjs" 2>&1 | tee "$CHAT_BROWSER_ARTIFACTS/emulator.log"; then
    status=0
  else
    status=1
    rc=1
  fi
  printf 'execution_status=%s\n' "$status" > "$CHAT_BROWSER_ARTIFACTS/status.txt"
  # Require actual canonical result plus independent zero-error evidence, including
  # errors observed after the script's earlier gates. Never convert a failure to PASS.
  if ! node --input-type=module - "$CHAT_BROWSER_ARTIFACTS" "$mode" <<'JS'
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const [dir,mode]=process.argv.slice(2);
const read=name=>JSON.parse(readFileSync(join(dir,name),'utf8'));
const result=read('result.json'),identity=read('browser-version.json');
assert.equal(result.status,'PASS');
assert.equal(result.browserEngine,'webkit');
assert.equal(identity.runnerKind,'preserved-native-wpe');
assert.equal(identity.engine,'webkit');
assert.ok(result.phases.length>0);
assert.equal(read('browser-diagnostics.json').filter(e=>e.type==='pageerror').length,0);
assert.deepEqual(read('browser-runtime-evidence.json').nativeRuntimeFailures,[]);
if(mode==='migration'){
  const m=read('migration-result.json'),c=read('migration-cancellation-result.json');
  assert.equal(m.status,'FUNCTIONAL_PASS');
  assert.equal(m.imported,10);assert.equal(m.uniqueImports,10);assert.equal(m.reloadPreserved,true);
  assert.equal(m.noEarlyTransport,true);assert.equal(m.canonicalEventBothTabs,true);
  assert.equal(c.status,'FUNCTIONAL_PASS');assert.equal(c.transportAttempts,0);assert.equal(c.legacyPreserved,true);
  assert.equal(c.cancelled,c.waiting);
}else{
  assert.ok(result.phases.length>=17);
  assert.equal(result.historySamples.recoveredCount,181);
}
console.log('strict_native_integrated_'+mode+'=success');
JS
  then rc=1; fi
  cleanup || rc=1
  finish_observation || rc=1
done
if [[ "$rc" == 0 ]]; then
  printf 'CANDIDATE_SCOPE_PASS=%s\n' "$scope"
fi
exit "$rc"

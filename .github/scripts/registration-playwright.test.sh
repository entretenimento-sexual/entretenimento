#!/usr/bin/env bash
set -euo pipefail

wrapper="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/registration-playwright.sh"
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cat > "$fixture/playwright-cli" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "${FAKE_STDOUT:-}"
printf '%s\n' "${FAKE_STDERR:-}" >&2
exit "${FAKE_STATUS:-0}"
MOCK
chmod +x "$fixture/playwright-cli"
export PATH="$fixture:$PATH"

expect_status() {
  local expected_status=$1 actual=0
  shift
  bash "$wrapper" "$@" > "$fixture/output" 2>&1 || actual=$?
  if [[ $actual != "$expected_status" ]]; then
    cat "$fixture/output" >&2
    echo "Expected exit $expected_status, received $actual" >&2
    exit 1
  fi
}

export FAKE_STDERR='' FAKE_STATUS=0
export FAKE_STDOUT=$'### Result\n{"status":"PASS"}\n### Ran Playwright code\nreturn { status: "PASS" };'
expect_status 0 run-code ignored
expect_status 0 --expect-result '{"status":"PASS"}' run-code ignored
export FAKE_STDOUT=$'### Error\nReferenceError: URL is not defined'
expect_status 1 run-code ignored
export FAKE_STDOUT='' FAKE_STDERR=$'### Error\r\nTimeoutError: locator.waitFor'
expect_status 1 run-code ignored
export FAKE_STDERR='' FAKE_STDOUT=$'\033[31m### Error\033[0m\nAssertion failed'
expect_status 1 run-code ignored
export FAKE_STDOUT=$'### Ran Playwright code\nreturn {"status":"PASS"};'
expect_status 1 --expect-result '{"status":"PASS"}' run-code ignored
expect_status 0 run-code ignored
export FAKE_STDOUT=$'### Result\n{"status":"WRONG"}'
expect_status 1 --expect-result '{"status":"PASS"}' run-code ignored
export FAKE_STDOUT=$'### Result\n{"status":"PASS"}\n### Error\nAssertion failed'
expect_status 1 --expect-result '{"status":"PASS"}' run-code ignored
export FAKE_STDOUT='transport failure' FAKE_STATUS=7
expect_status 7 run-code ignored

echo 'PASS: 10 Playwright CLI exit/result contracts'

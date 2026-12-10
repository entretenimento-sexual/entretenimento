#!/usr/bin/env bash
# Playwright CLI 0.1.17 can report a command failure with exit status zero.
set -euo pipefail

expected=''
if [[ ${1:-} == --expect-result ]]; then
  if [[ $# -lt 3 || -z $2 ]]; then
    echo 'Usage: registration-playwright.sh [--expect-result JSON] COMMAND [ARGS...]' >&2
    exit 2
  fi
  expected=$2
  shift 2
fi
if [[ $# -eq 0 ]]; then
  echo 'Missing Playwright CLI command' >&2
  exit 2
fi

log=$(mktemp)
trap 'rm -f "$log"' EXIT
status=0
NO_COLOR=1 playwright-cli "$@" >"$log" 2>&1 || status=$?
cat "$log"
if (( status != 0 )); then
  exit "$status"
fi

# Inspect the actual CLI result, not the echoed JavaScript source.
# Normalize terminal color sequences and CRLF before matching section headers.
awk -v expected="$expected" '
  { gsub(/\033\[[0-9;]*[[:alpha:]]/, ""); sub(/\r$/, "") }
  /^### Error([[:space:]]|$)/ { failed = 1 }
  previous_result && $0 == expected { found = 1 }
  { previous_result = ($0 == "### Result") }
  END {
    if (failed) {
      print "Playwright CLI reported an error despite a zero exit status"
      exit 1
    }
    if (expected != "" && !found) {
      print "Playwright CLI did not return the required result: " expected
      exit 1
    }
  }
' "$log" >&2

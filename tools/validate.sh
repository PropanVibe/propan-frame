#!/bin/sh
set -eu
CDPATH='' cd "$(dirname "$0")/.."

usage() {
  cat <<'HELP'
Usage: ./tools/validate.sh [unit|browser|all]
  unit     Syntax, Node tests and package checks (default).
  browser  Chrome and Firefox ESR fixtures, serial and headless by default.
  all      Run unit first, then browser. Both browsers are required.
Set PROPAN_TEST_CHROME and PROPAN_TEST_FIREFOX to override executable paths.
For a visible Chrome window set PROPAN_TEST_HEADLESS=0.
HELP
}

require_browser() {
  if ! file=$(command -v "$1") || [ ! -f "$file" ] || [ ! -x "$file" ]; then
    printf 'Cannot run %s. Set %s to an executable path.\n' "$1" "$2" >&2
    exit 1
  fi
  printf '%s=%s\n' "$2" "$file"
}

check_unit() {
  for file in extension/core/*.js extension/layout/*.js extension/popup/*.js; do
    node --check "$file"
  done
  python3 -c 'import ast, pathlib; ast.parse(pathlib.Path("tools/package.py").read_text())'
  node --test tests/*.test.cjs
}

[ "$#" -le 1 ] || { usage >&2; exit 2; }
mode=${1-unit}
case "$mode" in
  -h|--help) usage; exit 0 ;;
  unit) check_unit; exit 0 ;;
  browser|all) ;;
  *) usage >&2; exit 2 ;;
esac

# An explicit Firefox executable makes a missing ESR an error, even after preflight.
export PROPAN_TEST_FIREFOX="${PROPAN_TEST_FIREFOX:-firefox-esr}"
export PROPAN_TEST_CHROME="${PROPAN_TEST_CHROME:-google-chrome}"
export PROPAN_TEST_HEADLESS="${PROPAN_TEST_HEADLESS:-1}"
case "$PROPAN_TEST_HEADLESS" in
  0|1) ;;
  *) echo 'PROPAN_TEST_HEADLESS must be 0 or 1.' >&2; exit 2 ;;
esac
require_browser "$PROPAN_TEST_FIREFOX" PROPAN_TEST_FIREFOX
require_browser "$PROPAN_TEST_CHROME" PROPAN_TEST_CHROME
if [ "$mode" = all ]; then
  check_unit
fi
node --test --test-concurrency=1 tests/browser/*.cjs

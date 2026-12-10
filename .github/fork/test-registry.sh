#!/usr/bin/env bash

set -euo pipefail

# shellcheck source=SCRIPTDIR/registry.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/registry.sh"
failures=0
calls=$(mktemp)
trap 'rm -f "$calls"' EXIT
known_digest="sha256:$(printf '0123456789abcdef%.0s' 1 2 3 4)"

curl() {
  printf '%s\n' "$*" >> "$calls"
  case "$CURL_SCENARIO" in
    found) printf 'HTTP/2 200\r\ncontent-type: application/vnd.oci.image.index.v1+json\r\ndocker-content-digest: %s\r\n\r\n200' "$known_digest" ;;
    no-digest) printf 'HTTP/2 200\r\ncontent-type: application/vnd.oci.image.index.v1+json\r\n\r\n200' ;;
    absent) printf 'HTTP/2 404\r\ncontent-type: application/json\r\n\r\n404' ;;
    server-error) printf 'HTTP/2 500\r\ncontent-type: text/plain\r\n\r\n500' ;;
    unreachable)
      printf 'curl: (6) Could not resolve host: registry.example\n000'
      return 6
      ;;
  esac
}

expect() {
  local name=$1 scenario=$2 attempts=$3 expected_status=$4 expected_output=$5 expected_retry=$6 output status=0
  : > "$calls"
  output=$(
    unset RETRY_ATTEMPTS RETRY_DELAY
    export CURL_SCENARIO=$scenario
    [[ -z "$attempts" ]] || export RETRY_ATTEMPTS=$attempts
    registry_tag_digest registry.example owner/image token latest
  ) || status=$?
  local retry
  retry=$(sed -nE 's/.*--retry ([0-9-]+) .*/\1/p' "$calls")
  if [[ "$status" == "$expected_status" && "$output" == "$expected_output" && "$retry" == "$expected_retry" \
    && $(wc -l < "$calls") -eq 1 ]] && grep -q -- ' -I ' "$calls" && grep -q -- ' --retry-all-errors ' "$calls" \
    && ! grep -qE -- '(^| )(--fail|--fail-with-body|-[A-Za-z]*f[A-Za-z]*)( |$)' "$calls"; then
    echo "ok   ${name}: status ${status}, '${output}', --retry ${retry}"
  else
    echo "FAIL ${name}: status ${status}, '${output}', --retry '${retry}', $(wc -l < "$calls") curl call(s): $(cat "$calls"); expected status ${expected_status}, '${expected_output}', --retry ${expected_retry}, one HEAD call with --retry-all-errors and without --fail"
    failures=$((failures + 1))
  fi
}

expect "tag found" found "" 0 "$known_digest" 3
expect "tag absent" absent "" 0 "" 3
expect "HTTP error fails" server-error "" 1 "error: HTTP 500" 3
expect "200 without digest fails" no-digest "" 1 "error: HTTP 200 without a Docker-Content-Digest header" 3
expect "transport error names curl's message" unreachable "" 1 "error: curl: (6) Could not resolve host: registry.example" 3
expect "one attempt means no retry" absent "1" 0 "" 0
expect "three attempts mean two retries" found "3" 0 "$known_digest" 2

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

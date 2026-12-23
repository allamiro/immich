#!/usr/bin/env bash
# Tests for tag-policy.sh: release-like names, channel names, registry tags and helpers.

set -euo pipefail

# shellcheck source=SCRIPTDIR/tag-policy.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/tag-policy.sh"
failures=0

expect() {
  local name=$1 expected=$2
  shift 2
  if "$@"; then actual=true; else actual=false; fi
  if [[ "$actual" == "$expected" ]]; then
    echo "ok   ${name}: ${actual}"
  else
    echo "FAIL ${name}: ${actual}, expected ${expected}"
    failures=$((failures + 1))
  fi
}

for name in v3.4.1 V3.4.1 v3 v3.4 3.4 3.4.1 3.4.1-rc.1 v3.4.1-rc.1 v2-hotfix v3.4.1-fork.1; do
  expect "looks_like_release ${name}" true looks_like_release "$name"
done
for name in main edge latest fork-identity e815b89 1234567 8c979c4 123-fix release-notes vnext; do
  expect "looks_like_release ${name}" false looks_like_release "$name"
done
for name in latest Latest EDGE main release stable nightly master; do
  expect "is_reserved_tag ${name}" true is_reserved_tag "$name"
done
for name in v3.4.1 V3.4.1 3.4.1 v3 v3.4.1-rc.1 3.4.1-fork.1 V3.4.1-fork.1 Latest release stable EDGE MAIN; do
  expect "is_foreign_tag ${name}" true is_foreign_tag "$name"
done
for name in v3.4.1-fork.1 v3.5.0-rc.1-fork.2 latest edge main fork-identity e815b89 1234567; do
  expect "is_foreign_tag ${name}" false is_foreign_tag "$name"
done

check_title() {
  local name=$1 expected=$2 actual
  actual=$(title_kind "${@:3}")
  if [[ "$actual" == "$expected" ]]; then
    echo "ok   title_kind ${name}: ${actual}"
  else
    echo "FAIL title_kind ${name}: ${actual}, expected ${expected}"
    failures=$((failures + 1))
  fi
}
check_title 'new title' current 'Allamiro Photos (unofficial fork of Immich)'
check_title 'new title with the exemption' current 'Allamiro Photos (unofficial fork of Immich)' true
check_title 'pre-rename title without the exemption' foreign 'Immich Allamiro (unofficial fork build)'
check_title 'pre-rename title with the exemption' pre-rename 'Immich Allamiro (unofficial fork build)' true
check_title 'other title with the exemption' foreign 'Immich Allamiro' true
check_title 'product name without the rest' foreign 'Allamiro Photos'
check_title 'empty title' foreign '' true
check_title 'upstream title' foreign 'base-images' true

first=$(random_delimiter)
second=$(random_delimiter)
if [[ "$first" =~ ^FORK_EOF_[0-9a-f]{24}$ && "$first" != "$second" ]]; then
  echo "ok   random_delimiter ${first} ${second}"
else
  echo "FAIL random_delimiter '${first}' '${second}'"
  failures=$((failures + 1))
fi

counter=$(mktemp)
trap 'rm -f "$counter"' EXIT
flaky() {
  echo x >> "$counter"
  [[ $(wc -l < "$counter") -ge 3 ]]
}
if RETRY_DELAY=0 retry flaky 2> /dev/null; then
  echo "ok   retry: succeeded after $(wc -l < "$counter" | tr -d ' ') attempts"
else
  echo "FAIL retry: gave up"
  failures=$((failures + 1))
fi
: > "$counter"
if RETRY_DELAY=0 RETRY_ATTEMPTS=2 retry flaky 2> /dev/null; then
  echo "FAIL retry: should give up after 2 attempts"
  failures=$((failures + 1))
else
  echo "ok   retry: gave up after $(wc -l < "$counter" | tr -d ' ') attempts"
fi

docker() {
  echo x >> "$counter"
  if [[ $(wc -l < "$counter") -ge "$TAG_FRESH_AT" ]]; then
    echo '{"digest":"sha256:new"}'
  else
    echo '{"digest":"sha256:old"}'
  fi
}
check_readback() {
  local name=$1 fresh_at=$2 attempts=$3 expected_status=$4 expected_output=$5 expected_reads=$6 output status=0
  : > "$counter"
  output=$(TAG_FRESH_AT=$fresh_at TAG_READ_ATTEMPTS=$attempts RETRY_DELAY=0 expect_tag_digest image:latest sha256:new 2> /dev/null) || status=$?
  local reads
  reads=$(wc -l < "$counter" | tr -d ' ')
  if [[ "$status" == "$expected_status" && "$output" == "$expected_output" && "$reads" == "$expected_reads" ]]; then
    echo "ok   expect_tag_digest ${name}: ${reads} read(s), '${output}'"
  else
    echo "FAIL expect_tag_digest ${name}: status ${status}, ${reads} read(s), '${output}'"
    failures=$((failures + 1))
  fi
}
check_readback 'tag already moved' 1 '' 0 'image:latest -> sha256:new' 1
check_readback 'registry answers late' 3 '' 0 'image:latest -> sha256:new' 3
check_readback 'tag never moves' 99 3 1 '::error::image:latest points at sha256:old, expected sha256:new.' 3

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

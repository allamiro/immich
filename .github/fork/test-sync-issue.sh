#!/usr/bin/env bash
# Runs sync-issue.sh against a stub gh that keeps issues in a JSON file and a stub date, and checks
# when it creates, updates, comments on and closes an issue.

set -euo pipefail

helper="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/sync-issue.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

mkdir -p "${work}/bin"
cat > "${work}/bin/gh" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
state="$STUB_STATE"
if [[ -n "${STUB_FAIL:-}" && "$1 $2" == "$STUB_FAIL" ]]; then
  echo "stub gh: $1 $2 failed" >&2
  exit 1
fi
flag() {
  local name=$1
  shift
  while (($#)); do
    [[ "$1" == "$name" ]] && { echo "$2"; return; }
    shift
  done
}
case "$1 $2" in
  'issue list')
    label=$(flag --label "$@")
    jq --arg label "$label" '[.[] | select(.state == "open" and .label == $label) | {number, title, url: "https://example.invalid/issues/\(.number)"}]' "$state"
    ;;
  'issue create')
    number=$(($(jq length "$state") + 1))
    jq --arg title "$(flag --title "$@")" --arg label "$(flag --label "$@")" --rawfile body "$(flag --body-file "$@")" --argjson number "$number" \
      '. + [{number: $number, title: $title, label: $label, body: $body, state: "open", comments: []}]' "$state" > "${state}.new"
    mv "${state}.new" "$state"
    echo "https://example.invalid/issues/${number}"
    ;;
  'issue view')
    jq -r --argjson number "$3" '.[] | select(.number == $number) | .body' "$state"
    ;;
  'issue edit')
    jq --argjson number "$3" --rawfile body "$(flag --body-file "$@")" 'map(if .number == $number then .body = $body else . end)' "$state" > "${state}.new"
    mv "${state}.new" "$state"
    ;;
  'issue comment' | 'issue close')
    text=$(flag --body "$@")
    text=${text:-$(flag --comment "$@")}
    closed=false
    [[ "$2" == close ]] && closed=true
    jq --argjson number "$3" --arg text "$text" --argjson closed "$closed" \
      'map(if .number == $number then .comments += [$text] | (if $closed then .state = "closed" else . end) else . end)' "$state" > "${state}.new"
    mv "${state}.new" "$state"
    ;;
  *)
    echo "stub gh: unexpected $*" >&2
    exit 1
    ;;
esac
STUB
cat > "${work}/bin/date" << 'STUB'
#!/usr/bin/env bash
echo "$STUB_NOW"
STUB
chmod +x "${work}/bin/gh" "${work}/bin/date"

export PATH="${work}/bin:${PATH}"
export STUB_STATE="${work}/issues.json"
export REPOSITORY=owner/repo
echo '[]' > "$STUB_STATE"
echo 'Body' > "${work}/body.md"
key_a=$(printf a | shasum -a 256 | cut -d ' ' -f 1)
key_b=$(printf b | shasum -a 256 | cut -d ' ' -f 1)

expect() {
  local name=$1 expected=$2 actual=$3
  if [[ "$actual" == "$expected" ]]; then
    echo "ok   ${name}: ${actual}"
  else
    echo "FAIL ${name}: ${actual}, expected ${expected}"
    failures=$((failures + 1))
  fi
}

open_issue() {
  STUB_NOW=$1 "$helper" open conflict "$2" "${work}/body.md" "$3" | sed -n 's/^issue-action=//p'
}

comments() {
  jq --arg title "$1" '[.[] | select(.title == $title)][0].comments | length' "$STUB_STATE"
}

expect 'first run creates' created "$(open_issue 1000 'Sync conflict' "$key_a")"
expect 'same key an hour later only updates' updated "$(open_issue 4600 'Sync conflict' "$key_a")"
expect 'no comment yet' 0 "$(comments 'Sync conflict')"
expect 'new key comments' changed "$(open_issue 5000 'Sync conflict' "$key_b")"
expect 'same key just under a day later only updates' updated "$(open_issue 91399 'Sync conflict' "$key_b")"
expect 'same key a day after the last comment reminds' reminded "$(open_issue 91400 'Sync conflict' "$key_b")"
expect 'two comments' 2 "$(comments 'Sync conflict')"
expect 'one marker in the body' 1 "$(jq -r '.[0].body' "$STUB_STATE" | grep -c 'sync-state: key=')"
expect 'other title gets its own issue' created "$(open_issue 91500 'Sync conflict on fork/v3.4' "$key_a")"
expect 'issues in total' 2 "$(jq length "$STUB_STATE")"
expect 'find returns the matching title' '1 https://example.invalid/issues/1' "$("$helper" find conflict 'Sync conflict')"
expect 'close closes only that title' closed "$("$helper" close conflict 'Sync conflict on fork/v3.4' 'Resolved.' | sed -n 's/^issue-action=//p')"
expect 'states' 'open closed' "$(jq -r '[.[].state] | join(" ")' "$STUB_STATE")"
expect 'close without an open issue' none "$("$helper" close conflict 'Sync conflict on fork/v3.4' 'Resolved.' | sed -n 's/^issue-action=//p')"
if "$helper" open conflict 'Sync conflict' "${work}/body.md" not-a-key > /dev/null 2>&1; then
  expect 'invalid key is refused' refused accepted
else
  expect 'invalid key is refused' refused refused
fi

marker_key() {
  jq -r --arg title "$1" '[.[] | select(.title == $title)][0].body' "$STUB_STATE" | sed -nE 's/.*sync-state: key=([0-9a-f]{64}).*/\1/p'
}

key_c=$(printf c | shasum -a 256 | cut -d ' ' -f 1)
if STUB_FAIL='issue comment' STUB_NOW=100000 "$helper" open conflict 'Sync conflict' "${work}/body.md" "$key_c" > /dev/null 2>&1; then
  expect 'a failed comment fails the run' failed succeeded
else
  expect 'a failed comment fails the run' failed failed
fi
expect 'a failed comment keeps the old marker' "$key_b" "$(marker_key 'Sync conflict')"
expect 'the next run comments on the change' changed "$(open_issue 100100 'Sync conflict' "$key_c")"
expect 'the change comment is there' 3 "$(comments 'Sync conflict')"

if close_output=$(STUB_FAIL='issue list' "$helper" close conflict 'Sync conflict' 'Resolved.' 2>&1); then
  expect 'close fails when the issues cannot be listed' failed "succeeded: ${close_output//$'\n'/ }"
else
  expect 'close fails when the issues cannot be listed' failed failed
fi
expect 'the issue stays open' open "$(jq -r '.[0].state' "$STUB_STATE")"

if ((failures > 0)); then
  echo "${failures} check(s) failed"
  exit 1
fi
echo "All checks passed"

#!/usr/bin/env bash
# Keeps one open issue per sync problem for Fork Sync Upstream, found by label and exact title.
#
# sync-issue.sh open LABEL TITLE BODY_FILE STATE_KEY
#   Creates the issue, or replaces the body of the open one on every call. A comment is added only
#   when STATE_KEY differs from the key stored in the body, or when the last comment is at least
#   COMMENT_INTERVAL_SECONDS old (default 86400). The key and the time of the last comment are kept
#   in an HTML comment at the end of the body, so no other state is needed. Comment texts come from
#   CHANGED_COMMENT and REMINDER_COMMENT.
# sync-issue.sh find LABEL TITLE
#   Prints "NUMBER URL" of the open issue, or nothing.
# sync-issue.sh close LABEL TITLE COMMENT
#   Closes every open issue with that label and title, with COMMENT.
#
# Needs gh, jq, REPOSITORY (owner/name) and a token for gh. Writes issue-number, issue-url and
# issue-action (created, changed, reminded, updated, closed, none) to GITHUB_OUTPUT when it is set.

set -euo pipefail

usage() {
  sed -n '2,16p' "$0" >&2
  exit 2
}

: "${REPOSITORY:?REPOSITORY must be set}"
comment_interval=${COMMENT_INTERVAL_SECONDS:-86400}
marker_pattern='<!-- sync-state: key=[0-9a-f]{64} commented-at=[0-9]+ -->'

output() {
  if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
    echo "$1=$2" >> "$GITHUB_OUTPUT"
  fi
  echo "$1=$2"
}

open_issues() {
  gh issue list --repo "$REPOSITORY" --state open --label "$1" --limit 200 --json number,title,url |
    jq --raw-output --arg title "$2" '.[] | select(.title == $title) | "\(.number) \(.url)"'
}

find_issue() {
  open_issues "$1" "$2" | sed -n 1p
}

with_marker() {
  local body_file=$1 key=$2 commented_at=$3 marked
  marked=$(mktemp)
  grep -v -E "^${marker_pattern}\$" "$body_file" > "$marked" || true
  printf '\n<!-- sync-state: key=%s commented-at=%s -->\n' "$key" "$commented_at" >> "$marked"
  echo "$marked"
}

open_issue() {
  local label=$1 title=$2 body_file=$3 key=$4
  local now found number url current marker previous_key previous_comment action commented_at marked
  [[ -f "$body_file" ]] || { echo "Body file ${body_file} does not exist." >&2; exit 1; }
  [[ "$key" =~ ^[0-9a-f]{64}$ ]] || { echo "State key '${key}' is not a sha256 hex digest." >&2; exit 1; }
  [[ "$comment_interval" =~ ^[0-9]+$ ]] || { echo "COMMENT_INTERVAL_SECONDS must be a number." >&2; exit 1; }
  now=$(date +%s)

  found=$(find_issue "$label" "$title")
  if [[ -z "$found" ]]; then
    marked=$(with_marker "$body_file" "$key" "$now")
    url=$(gh issue create --repo "$REPOSITORY" --label "$label" --title "$title" --body-file "$marked" | tail -n 1)
    output issue-number "${url##*/}"
    output issue-url "$url"
    output issue-action created
    return
  fi

  number=${found%% *}
  url=${found#* }
  current=$(gh issue view "$number" --repo "$REPOSITORY" --json body --jq .body)
  marker=$(grep -o -E "$marker_pattern" <<< "$current" | tail -n 1 || true)
  previous_key=''
  previous_comment=0
  if [[ -n "$marker" ]]; then
    previous_key=$(sed -E 's/.*key=([0-9a-f]{64}).*/\1/' <<< "$marker")
    previous_comment=$(sed -E 's/.*commented-at=([0-9]+).*/\1/' <<< "$marker")
  fi

  if [[ "$previous_key" != "$key" ]]; then
    action=changed
  elif ((now - previous_comment >= comment_interval)); then
    action=reminded
  else
    action=updated
  fi
  commented_at=$previous_comment
  [[ "$action" == updated ]] || commented_at=$now

  case "$action" in
    changed) gh issue comment "$number" --repo "$REPOSITORY" --body "${CHANGED_COMMENT:-The problem changed. The description is updated.}" > /dev/null ;;
    reminded) gh issue comment "$number" --repo "$REPOSITORY" --body "${REMINDER_COMMENT:-The problem is still there.}" > /dev/null ;;
    *) echo "Issue ${number} describes the same problem and was commented on less than ${comment_interval} seconds ago; only the description was updated." ;;
  esac
  marked=$(with_marker "$body_file" "$key" "$commented_at")
  gh issue edit "$number" --repo "$REPOSITORY" --body-file "$marked" > /dev/null
  output issue-number "$number"
  output issue-url "$url"
  output issue-action "$action"
}

close_issues() {
  local label=$1 title=$2 comment=$3 number url closed=none found
  found=$(open_issues "$label" "$title")
  while read -r number url; do
    [[ -n "$number" ]] || continue
    gh issue close "$number" --repo "$REPOSITORY" --comment "$comment" > /dev/null
    echo "Closed ${url}"
    closed=closed
  done <<< "$found"
  output issue-action "$closed"
}

case "${1:-}" in
  open)
    [[ $# -eq 5 ]] || usage
    open_issue "$2" "$3" "$4" "$5"
    ;;
  find)
    [[ $# -eq 3 ]] || usage
    find_issue "$2" "$3"
    ;;
  close)
    [[ $# -eq 4 ]] || usage
    close_issues "$2" "$3" "$4"
    ;;
  *) usage ;;
esac

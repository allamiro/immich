#!/usr/bin/env bash
# Resolves the upstream merge conflicts that follow a fixed rule, for Fork Sync Upstream.
#
# resolve-conflicts.sh apply REPORT_FILE [--no-regenerate]
#   Runs inside `git merge` of upstream (MERGE_HEAD) into the fork (HEAD). Every unmerged path gets
#   the first rule that matches it. A rule resolves and stages the path only when all its conditions
#   hold; otherwise the path stays unmerged for the next layer. One tab separated line per decision
#   goes to REPORT_FILE:
#     resolved <path> <rule> <detail>
#     refused <path> <rule> <reason>
#     regenerate <task>        open-api, sql, pnpm-lock or i18n-format, for the caller to run
#     drop-row <number>        the carried pull request row removed from CARRIED_PRS_FILE
#   Rules:
#     generated  open-api/immich-openapi-specs.json and packages/sdk/src/fetch-client.ts (task
#                open-api), server/src/queries/*.sql (task sql), pnpm-lock.yaml (task pnpm-lock):
#                upstream's version, regenerated later. With --no-regenerate, only a lockfile whose
#                inputs are identical to upstream's is taken. mise.lock, mise.dev.lock and
#                mobile/ios/Podfile.lock: upstream's version only when their inputs are identical to
#                upstream's, never regenerated.
#     locale     i18n/<name>.json: three-way merge per key against the merge base, nested objects
#                included. A key changed or deleted on one side only takes that side, a key added on
#                one side only is kept, a key changed differently on both sides (or changed on one
#                side and deleted on the other) refuses the file. Written sorted like
#                `mise //:i18n:format-fix` (task i18n-format).
#     carried    a path whose fork-side commits since the merge base all belong to pull requests
#                listed in CARRIED_PRS_FILE that upstream merged into UPSTREAM_BRANCH, inside the
#                merged upstream range, and that no merge commit changed by hand: upstream's version.
#                The rows of those pull requests are removed from CARRIED_PRS_FILE.
#
# resolve-conflicts.sh markers OURS THEIRS PATH...
#   Exits 1 and names every path that still holds a conflict marker line. A line of seven `=`
#   counts only when the file has more of them than both sides have.
#
# resolve-conflicts.sh unpack ARCHIVE SHA256 COMMIT DIRECTORY
#   Checks that ARCHIVE has the SHA256 digest, extracts it into DIRECTORY and fetches the commit from
#   its wip.bundle into refs/sync/wip, refusing a bundle whose tip is not COMMIT.
#
# Environment: UPSTREAM_REPOSITORY (default immich-app/immich), UPSTREAM_BRANCH (default main),
# CARRIED_PRS_FILE (default .github/fork/upstream-prs.md). The carried rule needs gh with a token.

set -euo pipefail

upstream_repository=${UPSTREAM_REPOSITORY:-immich-app/immich}
upstream_branch=${UPSTREAM_BRANCH:-main}
carried_file=${CARRIED_PRS_FILE:-.github/fork/upstream-prs.md}
marker_line='^(<{7}|>{7}|\|{7})( |$)'

usage() {
  sed -n '2,37p' "$0" >&2
  exit 2
}

report() {
  local IFS=$'\t'
  echo "$*" >> "$report_file"
  echo "$*"
}

blob() {
  git rev-parse --verify --quiet "$1" 2> /dev/null || true
}

take_theirs() {
  if [[ -n "$(blob ":3:$1")" ]]; then
    git checkout --quiet --theirs -- "$1"
    git add -- "$1"
  else
    git rm --quiet --force -- "$1" > /dev/null
  fi
}

is_unmerged() {
  [[ -n "$(git ls-files --unmerged -- "$1")" ]]
}

inputs_match_upstream() {
  local path
  while IFS= read -r path; do
    [[ -n "$path" ]] || continue
    if is_unmerged "$path" || [[ "$(blob ":0:${path}")" != "$(blob "MERGE_HEAD:${path}")" ]]; then
      echo "$path"
      return 1
    fi
  done < <({
    git ls-files -- "$@"
    git ls-tree -r --name-only MERGE_HEAD -- "$@"
  } | sort -u)
}

regenerate_once() {
  grep -q -x -F "regenerate"$'\t'"$1" "$report_file" || report regenerate "$1"
}

regenerate_for_source() {
  local path=$1
  [[ "$no_regenerate" != true ]] || return 0
  [[ "$path" == *.spec.ts ]] && return 0
  if [[ "$path" == server/package.json || "$path" =~ ^server/src/.+\.ts$ ]]; then
    regenerate_once open-api
  fi
  if [[ "$path" =~ ^server/src/(repositories|schema)/.+\.ts$ ]]; then
    regenerate_once sql
  fi
}

rule_generated() {
  local path=$1 task='' different
  local -a inputs=()
  case "$path" in
    open-api/immich-openapi-specs.json | packages/sdk/src/fetch-client.ts) task=open-api ;;
    server/src/queries/*.sql) task=sql ;;
    pnpm-lock.yaml)
      task=pnpm-lock
      inputs=('package.json' '*/package.json' 'pnpm-workspace.yaml' '.npmrc' '*/.npmrc' '.pnpmfile.cjs' 'patches/*')
      ;;
    mise.lock | mise.dev.lock | */mise.lock | */mise.dev.lock)
      inputs=('mise.toml' '*/mise.toml' 'mise.*.toml' '*/mise.*.toml' '.miserc.toml' '*/.miserc.toml' '.mise.toml' '*/.mise.toml')
      ;;
    mobile/ios/Podfile.lock) inputs=('mobile/ios/Podfile' 'mobile/pubspec.yaml' 'mobile/pubspec.lock') ;;
    *) return 1 ;;
  esac

  if [[ -n "$task" && "$task" != pnpm-lock ]]; then
    if [[ "$no_regenerate" == true ]]; then
      report refused "$path" generated "upstream's version needs ${task} regenerated, which does not run here"
      return 0
    fi
    if [[ -z "$(blob ":3:${path}")" ]]; then
      report refused "$path" generated "upstream deleted the file"
      return 0
    fi
    take_theirs "$path"
    report resolved "$path" generated "upstream's version, regenerated by ${task}"
    regenerate_once "$task"
    return 0
  fi

  if ! different=$(inputs_match_upstream "${inputs[@]}"); then
    if [[ "$task" == pnpm-lock && "$no_regenerate" != true ]]; then
      take_theirs "$path"
      report resolved "$path" generated "upstream's version, regenerated by pnpm-lock because ${different} differs from upstream"
      regenerate_once pnpm-lock
      return 0
    fi
    report refused "$path" generated "its input ${different} differs from upstream's"
    return 0
  fi
  take_theirs "$path"
  report resolved "$path" generated "upstream's version, its inputs are identical to upstream's"
}

merge_locale() {
  jq -n -S --indent 2 --slurpfile base "$1" --slurpfile ours "$2" --slurpfile theirs "$3" '
    def merge3($b; $o; $t; $path):
      if $o == $t then $o
      elif $o == $b then $t
      elif $t == $b then $o
      elif ($o | type) == "object" and ($t | type) == "object" and (($b | type) == "object" or $b == null) then
        reduce ([$o, $t, ($b // {})] | map(keys) | add | unique)[] as $key ({};
          merge3(($b // {})[$key]; $o[$key]; $t[$key]; $path + [$key]) as $value
          | if $value == null then . else .[$key] = $value end)
      else error("key \($path | join(".")) differs on both sides")
      end;
    if ($ours[0] | type) != "object" or ($theirs[0] | type) != "object" then error("not a JSON object")
    else merge3($base[0] // {}; $ours[0]; $theirs[0]; []) end'
}

rule_locale() {
  local path=$1 side error_file merged
  [[ "$path" =~ ^i18n/[^/]+\.json$ && "$path" != i18n/package.json ]] || return 1
  if [[ -z "$(blob ":2:${path}")" || -z "$(blob ":3:${path}")" ]]; then
    report refused "$path" locale "one side deleted the file"
    return 0
  fi
  for side in 1 2 3; do
    if [[ -n "$(blob ":${side}:${path}")" ]]; then
      git show ":${side}:${path}" > "${work}/locale.${side}"
    else
      echo '{}' > "${work}/locale.${side}"
    fi
  done
  error_file="${work}/locale.error"
  merged="${work}/locale.merged"
  if ! merge_locale "${work}/locale.1" "${work}/locale.2" "${work}/locale.3" > "$merged" 2> "$error_file"; then
    report refused "$path" locale "$(sed -E 's/^jq: error[^:]*: //' "$error_file" | head -n 1)"
    return 0
  fi
  cp "$merged" "$path"
  git add -- "$path"
  report resolved "$path" locale "three-way merge per key"
  if [[ "$no_regenerate" != true ]]; then
    regenerate_once i18n-format
  fi
}

load_carried() {
  [[ -z "$carried_loaded" ]] || return 0
  carried_loaded=yes
  : > "${work}/carried"
  : > "${work}/carried.status"
  [[ -f "$carried_file" ]] || return 0
  local number head state base merge_commit status
  while read -r number head || [[ -n "${number:-}" ]]; do
    git merge-base --is-ancestor "$head" HEAD 2> /dev/null || continue
    status=merged
    if ! read -r state base merge_commit < <(gh pr view "$number" --repo "$upstream_repository" \
      --json state,baseRefName,mergeCommit --jq '[.state, .baseRefName, (.mergeCommit.oid // "-")] | join(" ")' 2> /dev/null); then
      status="unknown: its state could not be read from ${upstream_repository}"
    elif [[ "$state" != MERGED || "$base" != "$upstream_branch" || ! "$merge_commit" =~ ^[0-9a-f]{40}$ ]]; then
      status="${state} into ${base} upstream"
    elif ! git merge-base --is-ancestor "$merge_commit" MERGE_HEAD 2> /dev/null; then
      status="merged upstream in ${merge_commit::10}, which is not in the merged range"
    fi
    git rev-list --no-merges "$head" --not "${merge_bases[@]}" | sed "s/^/${number} /" >> "${work}/carried"
    echo "${number} ${status}" >> "${work}/carried.status"
  done < <(sed -n -E 's/^\| \[#([0-9]+)\]\([^)]*\) \|.*\| .([0-9a-f]{40}). \|.*$/\1 \2/p' "$carried_file")
}

hand_changed_merge() {
  local merge
  while IFS= read -r merge; do
    if grep -q '^@@@' < <(git diff-tree --cc -p "$merge" -- "$1"); then
      echo "$merge"
      return 0
    fi
  done < <(git rev-list --merges --full-history HEAD --not "${merge_bases[@]}" -- "$1")
  return 1
}

rule_carried() {
  local path=$1 commit number status numbers='' foreign='' blocked='' merge
  load_carried
  [[ -s "${work}/carried" ]] || return 1
  while IFS= read -r commit; do
    [[ -n "$commit" ]] || continue
    number=$(awk -v c="$commit" '$2 == c { print $1; exit }' "${work}/carried")
    if [[ -z "$number" ]]; then
      foreign=${foreign:-$commit}
      continue
    fi
    status=$(awk -v n="$number" '$1 == n { $1 = ""; sub(/^ /, ""); print; exit }' "${work}/carried.status")
    if [[ "$status" != merged ]]; then
      blocked=${blocked:-"pull request #${number} is ${status}"}
    fi
    [[ " ${numbers} " == *" ${number} "* ]] || numbers="${numbers:+${numbers} }${number}"
  done < <(git rev-list --no-merges HEAD --not "${merge_bases[@]}" -- "$path")
  [[ -n "$numbers" ]] || return 1
  if [[ -n "$blocked" ]]; then
    report refused "$path" carried "$blocked"
  elif [[ -n "$foreign" ]]; then
    report refused "$path" carried "fork commit ${foreign::10} is not part of a carried pull request"
  elif merge=$(hand_changed_merge "$path"); then
    report refused "$path" carried "merge commit ${merge::10} changed it by hand"
  else
    take_theirs "$path"
    report resolved "$path" carried "upstream's version, pull request #${numbers// /, #} merged upstream"
    for number in $numbers; do
      [[ " ${dropped} " == *" ${number} "* ]] || dropped="${dropped:+${dropped} }${number}"
    done
  fi
  return 0
}

drop_rows() {
  local number
  [[ -n "$dropped" && -f "$carried_file" ]] || return 0
  for number in $dropped; do
    grep -v -E "^\| \[#${number}\]\(" "$carried_file" > "${work}/carried.md" || true
    cat "${work}/carried.md" > "$carried_file"
    report drop-row "$number"
  done
  git add -- "$carried_file"
}

apply() {
  local path
  [[ -n "$(blob MERGE_HEAD)" ]] || { echo "No merge in progress." >&2; exit 1; }
  merge_bases=()
  while IFS= read -r path; do
    merge_bases+=("$path")
  done < <(git merge-base --all HEAD MERGE_HEAD)
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  carried_loaded=''
  dropped=''
  touch "$report_file"
  while IFS= read -r -d '' path; do
    regenerate_for_source "$path"
    rule_generated "$path" || rule_locale "$path" || rule_carried "$path" || true
  done < <(git diff --name-only --diff-filter=U -z)
  drop_rows
}

markers() {
  local ours=$1 theirs=$2 path count allowed side side_count status=0
  shift 2
  for path in "$@"; do
    [[ -f "$path" ]] || continue
    if grep -q -E "$marker_line" "$path"; then
      echo "$path"
      status=1
      continue
    fi
    count=$(grep -c -x '=======' "$path" || true)
    ((count > 0)) || continue
    allowed=0
    for side in "$ours" "$theirs"; do
      side_count=$(git show "${side}:${path}" 2> /dev/null | grep -c -x '=======' || true)
      ((side_count > allowed)) && allowed=$side_count
    done
    if ((count > allowed)); then
      echo "$path"
      status=1
    fi
  done
  return "$status"
}

unpack() {
  local archive=$1 digest=$2 commit=$3 directory=$4 actual
  [[ "$digest" =~ ^[0-9a-f]{64}$ && "$commit" =~ ^[0-9a-f]{40}$ ]] || { echo "Invalid digest or commit." >&2; exit 1; }
  actual=$(sha256sum "$archive" | cut -d ' ' -f 1)
  if [[ "$actual" != "$digest" ]]; then
    echo "${archive} has the digest ${actual}, expected ${digest}." >&2
    exit 1
  fi
  mkdir -p "$directory"
  tar -x -f "$archive" -C "$directory"
  git fetch --quiet --no-tags "${directory}/wip.bundle" "+refs/sync/wip:refs/sync/wip"
  if [[ "$(git rev-parse refs/sync/wip)" != "$commit" ]]; then
    echo "The bundle holds $(git rev-parse refs/sync/wip), expected ${commit}." >&2
    exit 1
  fi
}

case "${1:-}" in
  unpack)
    [[ $# -eq 5 ]] || usage
    unpack "$2" "$3" "$4" "$5"
    ;;
  apply)
    [[ $# -ge 2 && $# -le 3 ]] || usage
    report_file=$2
    no_regenerate=false
    if [[ $# -eq 3 ]]; then
      [[ "$3" == --no-regenerate ]] || usage
      no_regenerate=true
    fi
    apply
    ;;
  markers)
    [[ $# -ge 3 ]] || usage
    shift
    markers "$@"
    ;;
  *) usage ;;
esac

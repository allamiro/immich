#!/usr/bin/env bash

set -euo pipefail

: "${REPOSITORY:?}" "${UPSTREAM_BASE_COMMIT:?}" "${SOURCE_COMMIT:?}"
MIGRATIONS_DIR=${MIGRATIONS_DIR:-server/src/schema/migrations}
MIGRATIONS_DIR=${MIGRATIONS_DIR%/}
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=SCRIPTDIR/tag-policy.sh
source "${here}/tag-policy.sh"

fail() {
  echo "::warning::$*" >&2
  exit 1
}

tree_entries() {
  local listing
  listing=$(retry gh api "repos/${REPOSITORY}/git/trees/$1$2" \
    --jq '"truncated=\(.truncated)", (.tree[] | "\(.type)\t\(.sha)\t\(.path)")') ||
    fail "Could not read tree $1 of ${REPOSITORY}."
  [[ "$(head -n 1 <<< "$listing")" == truncated=false ]] ||
    fail "The GitHub API truncated tree $1 of ${REPOSITORY}."
  tail -n +2 <<< "$listing"
}

migration_blobs() {
  local tree name entries names blobs
  tree=$(retry gh api "repos/${REPOSITORY}/git/commits/$1" --jq .tree.sha) ||
    fail "Could not read commit $1 of ${REPOSITORY}."
  [[ "$tree" =~ ^[0-9a-f]{40}$ ]] || fail "Commit $1 of ${REPOSITORY} has no tree."
  IFS=/ read -r -a names <<< "$MIGRATIONS_DIR"
  for name in "${names[@]}"; do
    entries=$(tree_entries "$tree" '') || exit 1
    tree=$(awk -F '\t' -v name="$name" '$1 == "tree" && $3 == name { print $2 }' <<< "$entries")
    [[ -n "$tree" ]] || return 0
  done
  blobs=$(tree_entries "$tree" '?recursive=1') || exit 1
  awk -F '\t' '$1 == "blob" { print $3 "\t" $2 }' <<< "$blobs" | LC_ALL=C sort
}

base_blobs=$(migration_blobs "$UPSTREAM_BASE_COMMIT") || exit 1
source_blobs=$(migration_blobs "$SOURCE_COMMIT") || exit 1

LC_ALL=C comm -3 <(sed '/^$/d' <<< "$base_blobs") <(sed '/^$/d' <<< "$source_blobs") |
  awk -F '\t' -v dir="$MIGRATIONS_DIR" '{ print dir "/" ($1 == "" ? $2 : $1) }' |
  LC_ALL=C sort -u

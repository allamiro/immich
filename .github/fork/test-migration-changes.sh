#!/usr/bin/env bash

set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/migration-changes.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

pass() { echo "ok   $*"; }
flunk() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

mkdir -p "${work}/bin"
cat > "${work}/bin/gh" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == api && "$3" == --jq ]] || { echo "stub gh: unexpected $*" >&2; exit 1; }
path=$2
filter=$4
echo "$path" >> "$STUB_LOG"
cd "$STUB_REPO"
case "$path" in
  repos/*/git/commits/*)
    sha=${path##*/}
    [[ "${STUB_FAIL:-}" != commits ]] || { echo "HTTP 502" >&2; exit 1; }
    tree=$(git rev-parse --verify --quiet "${sha}^{tree}") || { echo "HTTP 404" >&2; exit 1; }
    jq -n --arg sha "$sha" --arg tree "$tree" '{sha: $sha, tree: {sha: $tree}}' | jq -r "$filter"
    ;;
  repos/*/git/trees/*)
    sha=${path##*/}
    recursive=()
    if [[ "$sha" == *'?recursive=1' ]]; then
      sha=${sha%'?recursive=1'}
      recursive=(-r -t)
      [[ "${STUB_FAIL:-}" != recursive ]] || { echo "HTTP 502" >&2; exit 1; }
    fi
    [[ "${STUB_FAIL:-}" != trees ]] || { echo "HTTP 502" >&2; exit 1; }
    git cat-file -e "${sha}^{tree}" 2> /dev/null || { echo "HTTP 404" >&2; exit 1; }
    git ls-tree ${recursive[@]+"${recursive[@]}"} "$sha" |
      jq -R 'capture("^(?<mode>[0-7]+) (?<type>[a-z]+) (?<sha>[0-9a-f]+)\t(?<path>.*)$")' |
      jq -s --arg sha "$sha" --argjson truncated "${STUB_TRUNCATED:-false}" \
        '{sha: $sha, tree: ., truncated: $truncated}' |
      jq -r "$filter"
    ;;
  *)
    echo "stub gh: unexpected path $path" >&2
    exit 1
    ;;
esac
STUB
chmod +x "${work}/bin/gh"

repo="${work}/repo"
git init -q "$repo"
git -C "$repo" config user.name test
git -C "$repo" config user.email test@example.invalid
migrations="${repo}/server/src/schema/migrations"
save() {
  git -C "$repo" add -A
  git -C "$repo" commit -q --allow-empty -m "$1"
  git -C "$repo" rev-parse HEAD
}

mkdir -p "$migrations" "${repo}/server/src/schema/tables" "${repo}/web"
for name in 1700000000000-Initial 1700000000001-AddAlbums 1700000000002-AddFaces; do
  echo "export const up = '${name}';" > "${migrations}/${name}.ts"
done
echo table > "${repo}/server/src/schema/tables/asset.table.ts"
base=$(save base)

git -C "$repo" checkout -q -b many "$base"
for i in $(seq 1 350); do
  echo "change ${i}" > "${repo}/web/file-${i}.ts"
done
echo changed > "${repo}/server/src/schema/tables/asset.table.ts"
echo "not a migration" > "${repo}/server/src/schema/migrations-notes.md"
many=$(save many)
changed_files=$(git -C "$repo" diff --name-only "$base" "$many" | wc -l | tr -d ' ')

git -C "$repo" checkout -q -b added "$many"
echo "export const up = 'fork';" > "${migrations}/1800000000000-ForkAlbumMove.ts"
added=$(save added)

git -C "$repo" checkout -q -b edited "$base"
echo "export const up = 'edited';" > "${migrations}/1700000000001-AddAlbums.ts"
rm "${migrations}/1700000000002-AddFaces.ts"
mkdir -p "${migrations}/nested"
echo nested > "${migrations}/nested/1800000000001-Nested.ts"
edited=$(save edited)

git -C "$repo" checkout -q -b none "$base"
rm -r "${repo}/server/src/schema/migrations"
none=$(save none)

run() {
  local base_commit=$1 source_commit=$2
  shift 2
  : > "${work}/calls"
  env PATH="${work}/bin:${PATH}" STUB_REPO="$repo" STUB_LOG="${work}/calls" \
    REPOSITORY=allamiro/immich UPSTREAM_BASE_COMMIT="$base_commit" SOURCE_COMMIT="$source_commit" \
    RETRY_ATTEMPTS=2 RETRY_DELAY=0 "$@" bash "$script" > "${work}/out" 2> "${work}/err"
}

expect_changes() {
  local name=$1 base_commit=$2 source_commit=$3 expected=$4
  shift 4
  local status=0
  run "$base_commit" "$source_commit" "$@" || status=$?
  if [[ "$status" -ne 0 ]]; then
    flunk "${name}: exit ${status} ($(tr '\n' ' ' < "${work}/err"))"
    return
  fi
  if [[ "$(cat "${work}/out")" != "$expected" ]]; then
    flunk "${name}: expected [${expected//$'\n'/, }], got [$(paste -sd, - < "${work}/out")]"
    return
  fi
  pass "${name}"
}

expect_failure() {
  local name=$1 base_commit=$2 source_commit=$3
  shift 3
  if run "$base_commit" "$source_commit" "$@"; then
    flunk "${name}: succeeded with [$(paste -sd, - < "${work}/out")]"
    return
  fi
  if [[ -s "${work}/out" ]]; then
    flunk "${name}: printed [$(paste -sd, - < "${work}/out")] on stdout"
    return
  fi
  if ! grep -q '^::warning::' "${work}/err"; then
    flunk "${name}: no warning on stderr ($(tr '\n' ' ' < "${work}/err"))"
    return
  fi
  pass "${name}: $(grep '^::warning::' "${work}/err" | head -n 1)"
}

if [[ "$changed_files" -le 300 ]]; then
  flunk "fixture: only ${changed_files} files differ, expected more than 300"
fi

expect_changes "${changed_files} changed files, none of them a migration" "$base" "$many" ''
if grep -q compare "${work}/calls"; then
  flunk "the compare API was called: $(paste -sd, - < "${work}/calls")"
fi
expect_changes 'identical commits' "$base" "$base" ''
expect_changes 'an added migration among more than 300 changed files' "$base" "$added" \
  'server/src/schema/migrations/1800000000000-ForkAlbumMove.ts'
expect_changes 'an edited, a removed and a nested migration' "$base" "$edited" \
  "$(printf '%s\n' \
    server/src/schema/migrations/1700000000001-AddAlbums.ts \
    server/src/schema/migrations/1700000000002-AddFaces.ts \
    server/src/schema/migrations/nested/1800000000001-Nested.ts)"
expect_changes 'the source has no migrations folder' "$base" "$none" \
  "$(printf 'server/src/schema/migrations/%s\n' 1700000000000-Initial.ts 1700000000001-AddAlbums.ts 1700000000002-AddFaces.ts)"
expect_changes 'the base has no migrations folder' "$none" "$base" \
  "$(printf 'server/src/schema/migrations/%s\n' 1700000000000-Initial.ts 1700000000001-AddAlbums.ts 1700000000002-AddFaces.ts)"
expect_changes 'MIGRATIONS_DIR with a trailing slash' "$base" "$added" \
  'server/src/schema/migrations/1800000000000-ForkAlbumMove.ts' MIGRATIONS_DIR=server/src/schema/migrations/

expect_failure 'the commits API fails' "$base" "$many" STUB_FAIL=commits
if [[ "$(grep -c 'git/commits/' "${work}/calls")" -ne 2 ]]; then
  flunk "the commits API was not retried: $(paste -sd, - < "${work}/calls")"
fi
expect_failure 'the trees API fails' "$base" "$many" STUB_FAIL=trees
expect_failure 'the recursive listing fails' "$base" "$many" STUB_FAIL=recursive
expect_failure 'the GitHub API truncates a tree' "$base" "$many" STUB_TRUNCATED=true
expect_failure 'the base commit does not exist' 0123456789abcdef0123456789abcdef01234567 "$many"

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

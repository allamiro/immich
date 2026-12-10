#!/usr/bin/env bash

set -euo pipefail

fail() {
  echo "::error::$*" >&2
  exit 1
}

: "${LINE:?}" "${HEAD_SHA:?}" "${REPOSITORY:?}"
UPSTREAM_REPOSITORY=${UPSTREAM_REPOSITORY:-immich-app/immich}
upstream_owner=${UPSTREAM_REPOSITORY%%/*}

[[ "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]] || fail "Commit '${HEAD_SHA}' is not a full SHA."

minor=''
if [[ "$LINE" =~ ^fork/v([0-9]+)\.([0-9]+)(\.[0-9]+)?$ ]] ||
  [[ "$LINE" =~ ^v([0-9]+)\.([0-9]+)\.[0-9]+(-[A-Za-z0-9.]+)?-fork\.[0-9]+$ ]]; then
  minor="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}"
fi

if [[ -z "$minor" ]]; then
  ref=main
  commit=$(gh api "repos/${UPSTREAM_REPOSITORY}/commits/main" --jq .sha) || fail "Could not read upstream main."
else
  ref="release/v${minor}"
  errors=$(mktemp)
  if commit=$(gh api "repos/${UPSTREAM_REPOSITORY}/branches/${ref}" --jq .commit.sha 2> "$errors"); then
    rm -f "$errors"
  elif grep -q 'HTTP 404' "$errors"; then
    rm -f "$errors"
    commit=''
    tags=$(gh api "repos/${UPSTREAM_REPOSITORY}/git/matching-refs/tags/v${minor}." --jq '.[].ref') ||
      fail "Could not list upstream v${minor}.* tags."
    tags=$(grep -E "^v${minor//./\\.}\.[0-9]+$" <<< "${tags//refs\/tags\//}" | sort -rV || true)
    for tag in $tags; do
      status=$(gh api "repos/${REPOSITORY}/compare/${upstream_owner}:${tag}...${HEAD_SHA}" --jq .status) ||
        fail "Could not compare upstream ${tag} with ${HEAD_SHA}."
      if [[ "$status" == ahead || "$status" == identical ]]; then
        ref=$tag
        commit=$(gh api "repos/${UPSTREAM_REPOSITORY}/commits/${tag}" --jq .sha) || fail "Could not read upstream ${tag}."
        break
      fi
    done
    [[ -n "$commit" ]] ||
      fail "Upstream has no release/v${minor} branch and no v${minor}.* tag contained in ${HEAD_SHA}; no base spec for line '${LINE}'."
  else
    cat "$errors" >&2
    rm -f "$errors"
    fail "Could not read upstream ${ref}."
  fi
fi

[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || fail "Upstream ${ref} resolved to '${commit}', not a commit."

echo "upstream-ref=${ref}"
echo "upstream-commit=${commit}"
echo "spec-url=https://raw.githubusercontent.com/${UPSTREAM_REPOSITORY}/${commit}/open-api/immich-openapi-specs.json"

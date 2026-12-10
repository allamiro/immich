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

minor_of() {
  if [[ "$1" =~ ^fork/v([0-9]+)\.([0-9]+)(\.[0-9]+)?$ ]] ||
    [[ "$1" =~ ^v([0-9]+)\.([0-9]+)\.[0-9]+(-[A-Za-z0-9.]+)?-fork\.[0-9]+$ ]]; then
    echo "${BASH_REMATCH[1]}.${BASH_REMATCH[2]}"
  fi
}

minor=$(minor_of "$LINE")
if [[ -z "$minor" ]]; then
  lines=$(gh api --paginate "repos/${REPOSITORY}/git/matching-refs/heads/fork/v" --jq '.[].ref') ||
    fail "Could not list the fork's release lines."
  for line in $(grep -E '^fork/v[0-9]+\.[0-9]+(\.[0-9]+)?$' <<< "${lines//refs\/heads\//}" | sort -rV || true); do
    status=$(gh api "repos/${REPOSITORY}/compare/${line}...${HEAD_SHA}" --jq .status) ||
      fail "Could not compare ${line} with ${HEAD_SHA}."
    if [[ "$status" == ahead || "$status" == identical || "$status" == behind ]]; then
      echo "${HEAD_SHA} belongs to ${line}." >&2
      minor=$(minor_of "$line")
      break
    fi
  done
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
    tags=$(gh api --paginate "repos/${UPSTREAM_REPOSITORY}/git/matching-refs/tags/v${minor}." --jq '.[].ref') ||
      fail "Could not list upstream v${minor}.* tags."
    tags=$(grep -E "^v${minor//./\\.}\.[0-9]+(-[A-Za-z0-9.]+)?$" <<< "${tags//refs\/tags\//}" |
      awk '{ split($0, part, "-"); print part[1], (index($0, "-") ? 0 : 1), $0 }' |
      sort -k1,1Vr -k2,2nr -k3,3Vr | awk '{ print $3 }' || true)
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

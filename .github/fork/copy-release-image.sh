#!/usr/bin/env bash

set -euo pipefail

# shellcheck source=SCRIPTDIR/tag-policy.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/tag-policy.sh"

fail() {
  echo "::error::$*" >&2
  exit 1
}

: "${TAG:?}" "${SOURCE_IMAGE:?}" "${TARGET_IMAGE:?}" "${EXPECTED_COMMIT:?}"

[[ "$TAG" =~ $FORK_TAG_PATTERN ]] || fail "'${TAG}' is not a fork release tag vX.Y.Z[-pre]-fork.N."
[[ "$EXPECTED_COMMIT" =~ ^[0-9a-f]{40}$ ]] || fail "Commit '${EXPECTED_COMMIT}' is not a full SHA."
[[ "$SOURCE_IMAGE" != "$TARGET_IMAGE" ]] || fail "Source and target image are both ${SOURCE_IMAGE}."

manifest_digest() {
  local errors output attempt=1 attempts=${RETRY_ATTEMPTS:-4} delay=${RETRY_DELAY:-2}
  errors=$(mktemp)
  until output=$(docker buildx imagetools inspect "$1" --format '{{json .Manifest}}' 2> "$errors"); do
    if grep -qi 'not found' "$errors"; then
      rm -f "$errors"
      return
    fi
    cat "$errors" >&2
    if [[ "$attempt" -ge "$attempts" ]]; then
      rm -f "$errors"
      return 1
    fi
    echo "Reading $1 failed (attempt ${attempt} of ${attempts}); retrying in ${delay}s." >&2
    sleep "$delay"
    attempt=$((attempt + 1))
    delay=$((delay * 2))
  done
  rm -f "$errors"
  jq -r '.digest' <<< "$output"
}

digest=$(manifest_digest "${SOURCE_IMAGE}:${TAG}") || fail "Could not read ${SOURCE_IMAGE}:${TAG}."
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "${SOURCE_IMAGE}:${TAG} does not exist."

config=$(retry docker buildx imagetools inspect "${SOURCE_IMAGE}@${digest}" --format '{{json .Image}}') ||
  fail "Could not read the image config of ${SOURCE_IMAGE}@${digest}."
revisions=$(jq -r 'if has("config") then [.] else [.[]] end | map(.config.Labels["org.opencontainers.image.revision"] // "none") | unique | join(" ")' <<< "$config")
[[ "$revisions" == "$EXPECTED_COMMIT" ]] ||
  fail "${SOURCE_IMAGE}:${TAG} was built from '${revisions}', but ${TAG} is ${EXPECTED_COMMIT}."

tags=("$TAG" "${EXPECTED_COMMIT::7}")
for tag in "${tags[@]}"; do
  existing=$(manifest_digest "${TARGET_IMAGE}:${tag}") || fail "Could not read ${TARGET_IMAGE}:${tag}."
  if [[ -n "$existing" && "$existing" != "$digest" ]]; then
    fail "${TARGET_IMAGE}:${tag} already points at ${existing}, not ${digest}. Published release and commit tags are never moved."
  fi
done

source_latest=$(manifest_digest "${SOURCE_IMAGE}:latest") || fail "Could not read ${SOURCE_IMAGE}:latest."
if [[ "$source_latest" == "$digest" ]]; then
  target_latest=$(manifest_digest "${TARGET_IMAGE}:latest") || fail "Could not read ${TARGET_IMAGE}:latest."
  if [[ -z "$target_latest" || "$target_latest" == "$digest" ]]; then
    tags+=(latest)
  else
    echo "${TARGET_IMAGE}:latest already points at ${target_latest}; it is left as it is." >&2
  fi
else
  echo "${SOURCE_IMAGE}:latest is not ${TAG}; latest is not copied." >&2
fi

arguments=()
for tag in "${tags[@]}"; do
  arguments+=(--tag "${TARGET_IMAGE}:${tag}")
done
docker buildx imagetools create "${arguments[@]}" "${SOURCE_IMAGE}@${digest}" >&2

for tag in "${tags[@]}"; do
  actual=$(manifest_digest "${TARGET_IMAGE}:${tag}") || fail "Could not read ${TARGET_IMAGE}:${tag} after copying."
  [[ "$actual" == "$digest" ]] || fail "${TARGET_IMAGE}:${tag} points at '${actual}', expected ${digest}."
  echo "${TARGET_IMAGE}:${tag} -> ${digest}" >&2
done

echo "digest=${digest}"
echo "tags=${tags[*]}"

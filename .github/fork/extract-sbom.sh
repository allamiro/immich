#!/usr/bin/env bash

set -euo pipefail

# shellcheck source=SCRIPTDIR/tag-policy.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/tag-policy.sh"

fail() {
  echo "::error::$*" >&2
  exit 1
}

if [[ $# -ne 3 ]]; then
  echo "usage: $0 <image> <manifest-list-digest> <output-directory>" >&2
  exit 64
fi

image=$1
digest=$2
directory=$3
platforms=${EXPECTED_PLATFORMS:-linux/amd64 linux/arm64}
attestation_limit=$((16 * 1024 * 1024))

[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "'${digest}' is not a sha256 digest."

sboms=$(retry docker buildx imagetools inspect "${image}@${digest}" --format '{{json .SBOM}}') ||
  fail "Could not read the SBOMs of ${image}@${digest}."

mkdir -p "$directory"
outputs=()
for platform in $platforms; do
  name=${platform//\//-}
  path="${directory}/${name}.spdx.json"
  jq -ce --arg platform "$platform" '
    if type == "object" and has($platform) then .[$platform].SPDX else null end
    | select(type == "object" and (.spdxVersion // "" | startswith("SPDX-")) and .SPDXID != null and (.packages // [] | length) > 0)' \
    <<< "$sboms" > "$path" || fail "${image}@${digest} has no SPDX SBOM for ${platform}."
  size=$(wc -c < "$path" | tr -d ' ')
  [[ "$size" -le "$attestation_limit" ]] ||
    fail "The ${platform} SBOM of ${image}@${digest} has ${size} bytes; an attestation carries at most ${attestation_limit}."
  echo "${platform} SBOM: $(jq -r '"\(.spdxVersion), \(.packages | length) packages, \(.documentNamespace)"' "$path"), ${size} bytes" >&2
  outputs+=("${name}=${path}")
done

printf '%s\n' "${outputs[@]}"

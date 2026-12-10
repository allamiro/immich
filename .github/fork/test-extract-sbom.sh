#!/usr/bin/env bash

set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/extract-sbom.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

image=ghcr.io/allamiro/allamiro-photos-server
digest="sha256:$(printf 'a%.0s' {1..64})"

mkdir -p "$work/bin"
cat > "$work/bin/docker" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$STUB_STATE/calls"
[[ "$1 $2 $3" == 'buildx imagetools inspect' && "$5 $6" == '--format {{json .SBOM}}' ]] || exit 3
if [[ -e "$STUB_STATE/flaky" ]]; then
  rm "$STUB_STATE/flaky"
  echo "ERROR: failed to do request: Head: read: connection reset by peer" >&2
  exit 1
fi
cat "$STUB_STATE/sbom.json"
STUB
chmod +x "$work/bin/docker"

spdx_document() {
  jq -nc --arg arch "$1" '{spdxVersion: "SPDX-2.3", SPDXID: "SPDXRef-DOCUMENT", name: "sbom",
    documentNamespace: "https://docker.com/docker.io/\($arch)-namespace", packages: [{name: "node", SPDXID: "SPDXRef-node"}]}'
}

both_platforms() {
  jq -nc --argjson amd64 "$(spdx_document amd64)" --argjson arm64 "$(spdx_document arm64)" \
    '{"linux/amd64": {SPDX: $amd64}, "linux/arm64": {SPDX: $arm64}}'
}

pass() { echo "ok   $*"; }
flunk() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

flaky() {
  touch "$state/flaky"
}

tagged() {
  case_digest=latest
}

check() {
  local name=$1 sbom=$2 expected_status=$3 expected_output=$4 expected_error=$5
  shift 5
  local state="$work/$RANDOM$RANDOM" output status=0 problems='' case_digest=$digest
  mkdir -p "$state"
  printf '%s' "$sbom" > "$state/sbom.json"
  : > "$state/calls"
  "$@"
  expected_output=${expected_output//@OUT@/$state/out}
  output=$(env PATH="$work/bin:$PATH" STUB_STATE="$state" RETRY_DELAY=0 \
    bash "$script" "$image" "$case_digest" "$state/out" 2> "$state/stderr") || status=$?
  [[ "$status" == "$expected_status" ]] || problems+=" status ${status}, expected ${expected_status};"
  [[ "$output" == "$expected_output" ]] || problems+=" output '${output}', expected '${expected_output}';"
  if [[ -n "$expected_error" ]] && ! grep -qF -- "$expected_error" "$state/stderr"; then
    problems+=" stderr lacks '${expected_error}';"
  fi
  if [[ "$expected_status" == 0 ]]; then
    for arch in amd64 arm64; do
      if ! jq -e --argjson expected "$(spdx_document "$arch")" '. == $expected' "$state/out/linux-${arch}.spdx.json" > /dev/null 2>&1; then
        problems+=" out/linux-${arch}.spdx.json is not the ${arch} SBOM of the image;"
      fi
    done
  fi
  if [[ "$case_digest" == "$digest" ]] && ! grep -qxF "buildx imagetools inspect ${image}@${digest} --format {{json .SBOM}}" "$state/calls"; then
    problems+=" the SBOM was not read by digest;"
  fi
  if [[ -z "$problems" ]]; then
    pass "$name"
  else
    flunk "${name}:${problems}"
    sed 's/^/  stderr: /' "$state/stderr"
  fi
}

paths=$'linux-amd64=@OUT@/linux-amd64.spdx.json\nlinux-arm64=@OUT@/linux-arm64.spdx.json'
head -c 16777216 /dev/zero | tr '\0' x > "$work/padding"
both_platforms | jq -c --rawfile padding "$work/padding" '.["linux/arm64"].SPDX.comment = $padding' > "$work/oversized.json"

check 'writes the SPDX SBOM of each platform and prints their paths' "$(both_platforms)" 0 "$paths" '' true

check 'retries a registry read that failed in transit' "$(both_platforms)" 0 "$paths" '' flaky

check 'fails a platform without an SBOM' "$(jq -c 'del(.["linux/arm64"])' <<< "$(both_platforms)")" 1 \
  '' "${image}@${digest} has no SPDX SBOM for linux/arm64" true

check 'fails a single-platform answer' "$(spdx_document amd64 | jq -c '{SPDX: .}')" 1 '' \
  "${image}@${digest} has no SPDX SBOM for linux/amd64" true

check 'fails an SBOM that is not SPDX' "$(jq -c '.["linux/amd64"].SPDX |= del(.spdxVersion)' <<< "$(both_platforms)")" 1 '' \
  "${image}@${digest} has no SPDX SBOM for linux/amd64" true

check 'fails an SBOM without packages' "$(jq -c '.["linux/arm64"].SPDX.packages = []' <<< "$(both_platforms)")" 1 \
  '' "${image}@${digest} has no SPDX SBOM for linux/arm64" true

check 'fails an SBOM larger than an attestation can carry' "$(< "$work/oversized.json")" 1 \
  '' 'linux/arm64 SBOM of' true

check 'fails a digest that is not a sha256 digest' "$(both_platforms)" 1 '' "'latest' is not a sha256 digest" tagged

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

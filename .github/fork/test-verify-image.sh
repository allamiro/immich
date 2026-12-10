#!/usr/bin/env bash

set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/verify-image.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

repository=allamiro/immich
image=ghcr.io/allamiro/allamiro-photos-server
legacy=ghcr.io/allamiro/immich-server-allamiro
commit=6ff897a98bc68a5bea28d924fac63638f6fbbcb3
run_id=12345678
release=v3.4.2-fork.2
digest="sha256:$(printf 'a%.0s' {1..64})"
other="sha256:$(printf 'b%.0s' {1..64})"
workflow="https://github.com/${repository}/.github/workflows/fork-build-image.yml"
issuer=https://token.actions.githubusercontent.com
signer="${repository}/.github/workflows/fork-build-image.yml"
spdx=https://spdx.dev/Document/v2.3
labels="org.opencontainers.image.revision=${commit}
io.github.allamiro.fork.unofficial=true"
title='Allamiro Photos (unofficial fork of Immich)'

mkdir -p "$work/bin"

cat > "$work/bin/docker" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1 $2 $3" == 'buildx imagetools inspect' && "$5" == --format ]] || exit 3
[[ "$4" == *@sha256:* ]] || exit 3
case "$6" in
  '{{json .Manifest}}') cat "$STUB_STATE/manifest.json" ;;
  '{{json .Image}}') cat "$STUB_STATE/image.json" ;;
  '{{json .Provenance}}') cat "$STUB_STATE/provenance.json" ;;
  '{{json .SBOM}}') cat "$STUB_STATE/sbom.json" ;;
  *) exit 3 ;;
esac
STUB

cat > "$work/bin/curl" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
url=${*: -1}
headers=''
while [[ $# -gt 0 ]]; do
  if [[ "$1" == -D ]]; then
    headers=$2
  fi
  shift
done
path=${url#https://*/v2/}
case "$url" in
  */token\?scope=*) echo '{"token":"stub"}' ;;
  */manifests/*)
    tag=${path##*/manifests/}
    found=$(awk -v ref="${path%%/manifests/*}:${tag}" '$1 == ref { print $2 }' "$STUB_STATE/registry")
    if [[ -n "$found" ]]; then
      printf 'HTTP/2 200\r\ndocker-content-digest: %s\r\n\r\n200' "$found"
    else
      printf 'HTTP/2 404\r\n\r\n404'
    fi
    ;;
  */tags/list*)
    printf 'HTTP/2 200\r\n\r\n' > "$headers"
    awk -v repo="${path%%/tags/list*}" 'index($1, repo ":") == 1 { print substr($1, length(repo) + 2) }' "$STUB_STATE/registry" |
      jq -R . | jq -sc '{tags: .}'
    ;;
  *) exit 3 ;;
esac
STUB

cat > "$work/bin/cosign" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == verify ]] || exit 3
shift
regexp='' expected_issuer='' ref=''
while [[ $# -gt 0 ]]; do
  case "$1" in
    --certificate-identity-regexp) regexp=$2; shift 2 ;;
    --certificate-oidc-issuer) expected_issuer=$2; shift 2 ;;
    -*) echo "stub: unexpected flag $1" >&2; exit 3 ;;
    *) ref=$1; shift ;;
  esac
done
if [[ -z "$regexp" || -z "$expected_issuer" || "$ref" != *@sha256:* ]]; then
  echo "stub: cosign verify needs an identity regexp, an issuer and a digest reference" >&2
  exit 3
fi
while read -r signed identity issuer; do
  if [[ "$signed" == "$ref" && "$issuer" == "$expected_issuer" && "$identity" =~ $regexp ]]; then
    printf '[{"critical":{"image":{"docker-manifest-digest":"%s"}},"optional":{"Subject":"%s"}}]\n' "${ref#*@}" "$identity"
    exit 0
  fi
done < "$STUB_STATE/signatures"
echo "Error: no matching signatures" >&2
exit 1
STUB

cat > "$work/bin/gh" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1 $2" == 'attestation verify' ]] || exit 3
shift 2
subject='' repo='' signer='' predicate='' format=''
while [[ $# -gt 0 ]]; do
  case "$1" in
    -R | --repo) repo=$2; shift 2 ;;
    --signer-workflow) signer=$2; shift 2 ;;
    --predicate-type) predicate=$2; shift 2 ;;
    --format) format=$2; shift 2 ;;
    -L | --limit) shift 2 ;;
    -*) echo "stub: unexpected flag $1" >&2; exit 3 ;;
    *) subject=$1; shift ;;
  esac
done
if [[ "$subject" != oci://*@sha256:* || -z "$repo" || -z "$signer" || -z "$predicate" || "$format" != json ]]; then
  echo "stub: gh attestation verify needs oci://<image>@<digest>, -R, --signer-workflow, --predicate-type and --format json" >&2
  exit 3
fi
digest=${subject##*@sha256:}
result=$(jq -c --arg repo "$repo" --arg signer "$signer" --arg predicate "$predicate" --arg digest "$digest" '
  [.[] | select(.repo == $repo and .signer == $signer and .predicateType == $predicate and any(.subject[]; .digest.sha256 == $digest))
    | {verificationResult: {statement: {predicateType, subject, predicate}, signature: {certificate: {buildSignerURI: .signer}}}}]' \
  "$STUB_STATE/attestations.json")
if [[ "$result" == '[]' ]]; then
  echo "Error: no matching attestations found" >&2
  exit 1
fi
echo "$result"
STUB
chmod +x "$work/bin/"*

platform_config() {
  jq -nc --arg repository "$repository" --arg commit "$commit" --arg run "$run_id" --arg release "$release" \
    --arg labels "$labels" --arg title "$title" '
    ("https://github.com/" + $repository) as $url |
    {config: {
      Env: [
        "IMMICH_BUILD=\($run)", "IMMICH_BUILD_URL=\($url)/actions/runs/\($run)", "IMMICH_BUILD_IMAGE=\($release)",
        "IMMICH_BUILD_IMAGE_URL=\($url)/pkgs/container/allamiro-photos-server", "IMMICH_REPOSITORY=\($repository)",
        "IMMICH_REPOSITORY_URL=\($url)", "IMMICH_SOURCE_REF=\($release)", "IMMICH_SOURCE_COMMIT=\($commit)",
        "IMMICH_SOURCE_URL=\($url)/commit/\($commit)"],
      Labels: (([$labels | split("\n")[] | capture("^(?<key>[^=]+)=(?<value>.*)$")] | from_entries) + {"org.opencontainers.image.title": $title})}}'
}

spdx_document() {
  jq -nc --arg arch "$1" '{spdxVersion: "SPDX-2.3", SPDXID: "SPDXRef-DOCUMENT", name: "sbom",
    documentNamespace: "https://docker.com/docker.io/\($arch)-namespace", packages: [{name: "node", SPDXID: "SPDXRef-node"}]}'
}

sbom_attestation() {
  local name=$1 arch=$2 signer_workflow=${3:-$signer} predicate_type=${4:-$spdx} repo=${5:-$repository}
  jq -nc --arg name "$name" --arg digest "${digest#sha256:}" --arg signer "$signer_workflow" --arg type "$predicate_type" \
    --arg repo "$repo" --argjson predicate "$(spdx_document "$arch")" \
    '{repo: $repo, signer: $signer, predicateType: $type, subject: [{name: $name, digest: {sha256: $digest}}], predicate: $predicate}'
}

both_sbom_attestations() {
  printf '[%s,%s]' "$(sbom_attestation "$image" amd64)" "$(sbom_attestation "$image" arm64)"
}

write_state() {
  local state=$1 config
  config=$(platform_config)
  jq -nc --arg digest "$digest" --arg labels "$labels" --arg title "$title" '{
    mediaType: "application/vnd.oci.image.index.v1+json", digest: $digest,
    manifests: [
      {platform: {os: "linux", architecture: "amd64"}},
      {platform: {os: "linux", architecture: "arm64"}},
      {platform: {os: "unknown", architecture: "unknown"}}],
    annotations: (([$labels | split("\n")[] | capture("^(?<key>[^=]+)=(?<value>.*)$")] | from_entries) + {"org.opencontainers.image.title": $title})}' \
    > "$state/manifest.json"
  jq -nc --argjson config "$config" '{"linux/amd64": $config, "linux/arm64": $config}' > "$state/image.json"
  jq -nc --arg url "https://github.com/${repository}" --arg commit "$commit" --arg run "$run_id" '
    {SLSA: {runDetails: {builder: {id: "\($url)/actions/runs/\($run)/attempts/1"},
      metadata: {buildkit_metadata: {vcs: {revision: $commit, source: "\($url).git"}}}}}} as $slsa |
    {"linux/amd64": $slsa, "linux/arm64": $slsa}' > "$state/provenance.json"
  jq -nc --argjson amd64 "$(spdx_document amd64)" --argjson arm64 "$(spdx_document arm64)" \
    '{"linux/amd64": {SPDX: $amd64}, "linux/arm64": {SPDX: $arm64}}' > "$state/sbom.json"
  printf '%s\n' "allamiro/allamiro-photos-server:${release} ${digest}" "allamiro/allamiro-photos-server:${commit::7} ${digest}" \
    "allamiro/allamiro-photos-server:latest ${other}" > "$state/registry"
  echo "${image}@${digest} ${workflow}@refs/tags/${release} ${issuer}" > "$state/signatures"
  both_sbom_attestations > "$state/attestations.json"
}

pass() { echo "ok   $*"; }
flunk() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

signed_as() {
  printf '%s %s %s\n' "${3:-${image}@${digest}}" "$1" "${2:-$issuer}" > "$state/signatures"
}

unsigned() {
  : > "$state/signatures"
}

attested() {
  local entries=''
  while [[ $# -gt 0 ]]; do
    entries+="${entries:+,}$(sbom_attestation "$1" "$2" "${3:-$signer}" "${4:-$spdx}" "${5:-$repository}")"
    shift 5
  done
  printf '[%s]' "$entries" > "$state/attestations.json"
}

without_platform_sbom() {
  jq -c --arg platform "$1" 'del(.[$platform])' "$state/sbom.json" > "$state/sbom.new"
  mv "$state/sbom.new" "$state/sbom.json"
}

check() {
  local name=$1 expected_status=$2 expected_lines=$3
  shift 3
  local state="$work/$RANDOM$RANDOM" status=0 missing=''
  mkdir -p "$state"
  write_state "$state"
  "$@"
  env PATH="$work/bin:$PATH" STUB_STATE="$state" RETRY_ATTEMPTS=1 RETRY_DELAY=0 \
    EXPECTED_REPOSITORY="$repository" EXPECTED_RUN_ID="$run_id" EXPECTED_COMMIT="$commit" EXPECTED_BUILD_IMAGE="$release" \
    EXPECTED_SOURCE_REF="$release" EXPECTED_PACKAGE=allamiro-photos-server EXPECTED_LABELS="$labels" \
    EXPECTED_TAGS="${release} ${commit::7}" bash "$script" "$image" "$digest" > "$state/output" 2>&1 || status=$?
  while IFS= read -r line; do
    [[ -n "$line" ]] || continue
    if ! grep -qF -- "$line" "$state/output"; then
      missing+="    ${line}"$'\n'
    fi
  done <<< "$expected_lines"
  if [[ "$status" == "$expected_status" && -z "$missing" ]]; then
    pass "$name"
  else
    flunk "${name}: status ${status} (expected ${expected_status}), missing lines:"
    printf '%s' "$missing"
    sed 's/^/  output: /' "$state/output"
  fi
}

check 'passes an image signed and attested by the build of a release tag' 0 \
  "ok   cosign signature of ${image}@${digest} by ${workflow}@refs/tags/${release}
ok   linux/amd64: SBOM attestation ${spdx} by ${signer} names ${image}@${digest}
ok   linux/arm64: SBOM attestation ${spdx} by ${signer} names ${image}@${digest}
all checks passed for ${image}@${digest}" true

check 'passes an image signed by the build of a branch' 0 \
  "ok   cosign signature of ${image}@${digest} by ${workflow}@refs/heads/main" \
  signed_as "${workflow}@refs/heads/main"

check 'passes SBOM attestations that name the image without its registry' 0 \
  "ok   linux/amd64: SBOM attestation ${spdx} by ${signer} names ${image}@${digest}
ok   linux/arm64: SBOM attestation ${spdx} by ${signer} names ${image}@${digest}" \
  attested "${image#ghcr.io/}" amd64 '' '' '' "${image#ghcr.io/}" arm64 '' '' ''

check 'fails an image without a cosign signature' 1 \
  "::error::${image}@${digest}: no cosign signature by ${workflow}@refs/(heads|tags)/ from ${issuer}" \
  unsigned

check 'fails a signature of another digest' 1 'no cosign signature' \
  signed_as "${workflow}@refs/tags/${release}" "$issuer" "${image}@${other}"

check 'fails a signature by another workflow of this repository' 1 'no cosign signature' \
  signed_as "https://github.com/${repository}/.github/workflows/fork-regression.yml@refs/heads/main"

check 'fails a workflow whose name only matches with an unescaped dot' 1 'no cosign signature' \
  signed_as "https://github.com/${repository}/.github/workflows/fork-build-imageXyml@refs/heads/main"

check 'fails a repository whose name starts with this one' 1 'no cosign signature' \
  signed_as "https://github.com/${repository}-copy/.github/workflows/fork-build-image.yml@refs/heads/main"

check 'fails the same workflow in another repository' 1 'no cosign signature' \
  signed_as "https://github.com/someone/immich/.github/workflows/fork-build-image.yml@refs/heads/main"

check 'fails an identity that only contains this workflow after another prefix' 1 'no cosign signature' \
  signed_as "https://github.com/someone/immich/.github/workflows/build.yml@refs/heads/${workflow}@refs/heads/main"

check 'fails the same workflow on a pull request ref' 1 'no cosign signature' \
  signed_as "${workflow}@refs/pull/7/merge"

check 'fails a signature from another OIDC issuer' 1 'no cosign signature' \
  signed_as "${workflow}@refs/heads/main" https://accounts.google.com

check 'fails an image without SBOM attestations' 1 \
  "::error::${image}@${digest}: linux/amd64: SBOM attestation ${spdx} by ${signer} could not be verified
::error::${image}@${digest}: linux/arm64: SBOM attestation ${spdx} by ${signer} could not be verified" \
  attested

check 'fails a platform whose SBOM is not attested' 1 \
  "ok   linux/amd64: SBOM attestation ${spdx} by ${signer} names ${image}@${digest}
::error::${image}@${digest}: linux/arm64: no SBOM attestation ${spdx} by ${signer} of ${image}@${digest} contains https://docker.com/docker.io/arm64-namespace" \
  attested "$image" amd64 '' '' ''

check 'fails SBOM attestations that name only the old image name' 1 \
  "linux/amd64: no SBOM attestation ${spdx} by ${signer} of ${image}@${digest}
linux/arm64: no SBOM attestation ${spdx} by ${signer} of ${image}@${digest}" \
  attested "$legacy" amd64 '' '' '' "$legacy" arm64 '' '' ''

check 'fails SBOM attestations signed by another workflow' 1 \
  "linux/amd64: SBOM attestation ${spdx} by ${signer} could not be verified" \
  attested "$image" amd64 "${repository}/.github/workflows/fork-regression.yml" '' '' \
  "$image" arm64 "${repository}/.github/workflows/fork-regression.yml" '' ''

check 'fails SBOM attestations of another repository' 1 \
  "linux/amd64: SBOM attestation ${spdx} by ${signer} could not be verified" \
  attested "$image" amd64 '' '' someone/immich "$image" arm64 '' '' someone/immich

check 'fails SBOM attestations of another predicate type' 1 \
  "linux/amd64: SBOM attestation ${spdx} by ${signer} could not be verified" \
  attested "$image" amd64 '' https://cyclonedx.org/bom '' "$image" arm64 '' https://cyclonedx.org/bom ''

check 'fails a platform without an SBOM in the image' 1 \
  "::error::${image}@${digest}: linux/arm64: no SBOM attestation" \
  without_platform_sbom linux/arm64

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

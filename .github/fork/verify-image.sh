#!/usr/bin/env bash
# Checks a published multi-arch image of this fork from the registry: every platform must carry the
# fork's build metadata, labels, provenance and SBOM, the index the fork's annotations, a cosign
# signature and an SBOM attestation per platform by this repository's fork-build-image.yml, and the
# tags must follow the fork's tag policy. Needs docker, jq, curl, cosign and gh on PATH.
#
# Usage: verify-image.sh <image> <manifest-list-digest>
#
# Environment:
#   EXPECTED_REPOSITORY  owner/name of this repository
#   EXPECTED_RUN_ID      run id of the build
#   EXPECTED_COMMIT      full source commit
#   EXPECTED_BUILD_IMAGE value of IMMICH_BUILD_IMAGE
#   EXPECTED_SOURCE_REF  value of IMMICH_SOURCE_REF
#   EXPECTED_PACKAGE     container package name
#   EXPECTED_LABELS      key=value lines every platform and the index must carry
#   EXPECTED_TAGS        space separated tags that must point at the digest; the channel tags
#                        latest, edge and main must not point at it unless listed here
#   EXPECTED_PLATFORMS   space separated platforms, default "linux/amd64 linux/arm64"
#   REGISTRY_USER, REGISTRY_TOKEN  optional credentials for listing tags; anonymous otherwise
#   SERVER_URL           default https://github.com

set -euo pipefail

# shellcheck source=SCRIPTDIR/tag-policy.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/tag-policy.sh"
# shellcheck source=SCRIPTDIR/registry.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/registry.sh"

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <image> <manifest-list-digest>" >&2
  exit 64
fi

image=$1
digest=$2
for tool in docker jq curl cosign gh; do
  command -v "$tool" > /dev/null || {
    echo "::error::$0 needs ${tool} on PATH" >&2
    exit 1
  }
done
: "${EXPECTED_REPOSITORY:?}" "${EXPECTED_RUN_ID:?}" "${EXPECTED_COMMIT:?}" "${EXPECTED_BUILD_IMAGE:?}"
: "${EXPECTED_PACKAGE:?}" "${EXPECTED_LABELS:?}" "${EXPECTED_TAGS:?}" "${EXPECTED_SOURCE_REF:?}"
platforms=${EXPECTED_PLATFORMS:-linux/amd64 linux/arm64}
server_url=${SERVER_URL:-https://github.com}
repository_url="${server_url}/${EXPECTED_REPOSITORY}"
signer_workflow="${EXPECTED_REPOSITORY}/.github/workflows/fork-build-image.yml"
oidc_issuer=https://token.actions.githubusercontent.com
problems=0
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

ok() { echo "ok   $*"; }
problem() {
  echo "::error::${image}@${digest}: $*"
  problems=$((problems + 1))
}
regex_escape() {
  sed -E 's/[][\\.^$*+?(){}|]/\\&/g' <<< "$1"
}
last_error() {
  grep -v '^Attempt [0-9]* of [0-9]* failed' "$1" | awk 'NF' | tail -n 1
}
identity_regexp="^$(regex_escape "${server_url}/${signer_workflow}")@refs/(heads|tags)/.+\$"

[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  echo "::error::'${digest}' is not a sha256 digest" >&2
  exit 1
}

reference="${image}@${digest}"
manifest=$(retry docker buildx imagetools inspect "$reference" --format '{{json .Manifest}}')
configs=$(retry docker buildx imagetools inspect "$reference" --format '{{json .Image}}')
provenance=$(retry docker buildx imagetools inspect "$reference" --format '{{json .Provenance}}')
sbom=$(retry docker buildx imagetools inspect "$reference" --format '{{json .SBOM}}')

expected_env=$(
  cat << EOF
IMMICH_BUILD=${EXPECTED_RUN_ID}
IMMICH_BUILD_URL=${repository_url}/actions/runs/${EXPECTED_RUN_ID}
IMMICH_BUILD_IMAGE=${EXPECTED_BUILD_IMAGE}
IMMICH_BUILD_IMAGE_URL=${repository_url}/pkgs/container/${EXPECTED_PACKAGE}
IMMICH_REPOSITORY=${EXPECTED_REPOSITORY}
IMMICH_REPOSITORY_URL=${repository_url}
IMMICH_SOURCE_REF=${EXPECTED_SOURCE_REF}
IMMICH_SOURCE_COMMIT=${EXPECTED_COMMIT}
IMMICH_SOURCE_URL=${repository_url}/commit/${EXPECTED_COMMIT}
EOF
)

published_platforms=$(jq -r '.manifests[] | select(.platform.os != "unknown") | "\(.platform.os)/\(.platform.architecture)"' <<< "$manifest" | sort)
if [[ "$published_platforms" == "$(tr ' ' '\n' <<< "$platforms" | sort)" ]]; then
  ok "platforms: $(paste -sd ' ' - <<< "$published_platforms")"
else
  problem "platforms are '$(paste -sd ' ' - <<< "$published_platforms")', expected '${platforms}'"
fi

for platform in $platforms; do
  config=$(jq --arg platform "$platform" '.[$platform] // empty' <<< "$configs")
  if [[ -z "$config" ]]; then
    problem "${platform}: no image config"
    continue
  fi

  while IFS= read -r pair; do
    key=${pair%%=*}
    actual=$(jq -r --arg key "$key" '.config.Env[] | select(startswith($key + "=")) | sub("^[^=]*="; "")' <<< "$config")
    if [[ "$actual" == "${pair#*=}" ]]; then
      ok "${platform}: ENV ${pair}"
    else
      problem "${platform}: ENV ${key}='${actual}', expected '${pair#*=}'"
    fi
  done <<< "$expected_env"

  repository_env=$(jq -r '.config.Env[] | select(startswith("IMMICH_REPOSITORY_URL="))' <<< "$config")
  if [[ "$repository_env" == *"$EXPECTED_REPOSITORY"* && "$repository_env" != *immich-app* ]]; then
    ok "${platform}: ${repository_env} names this repository and not immich-app"
  else
    problem "${platform}: ${repository_env:-IMMICH_REPOSITORY_URL missing}"
  fi

  upstream_env=$(jq -r '.config.Env[] | select(test("immich-app"))' <<< "$config")
  if [[ -z "$upstream_env" ]]; then
    ok "${platform}: no ENV names immich-app"
  else
    problem "${platform}: ENV names immich-app: ${upstream_env}"
  fi

  while IFS= read -r pair; do
    [[ -n "$pair" ]] || continue
    key=${pair%%=*}
    actual=$(jq -r --arg key "$key" '.config.Labels[$key] // "<missing>"' <<< "$config")
    if [[ "$actual" == "${pair#*=}" ]]; then
      ok "${platform}: LABEL ${pair}"
    else
      problem "${platform}: LABEL ${key}='${actual}', expected '${pair#*=}'"
    fi
  done <<< "$EXPECTED_LABELS"

  title=$(jq -r '.config.Labels["org.opencontainers.image.title"] // ""' <<< "$config")
  exempt_title=''
  case "$(title_kind "$title" "${ACCEPT_PRE_RENAME_TITLE:-false}")" in
    current) ok "${platform}: title '${title}' names ${FORK_PRODUCT}" ;;
    pre-rename)
      exempt_title=$title
      ok "${platform}: title '${title}' is the unchanged title of a release built before the rename"
      ;;
    *) problem "${platform}: title '${title}' does not start with ${FORK_PRODUCT}" ;;
  esac
  retired_labels=$(jq -r --arg name "$FORK_RETIRED_PRODUCT" --arg exempt "$exempt_title" '.config.Labels // {} | to_entries[] | select(.value | ascii_downcase | contains($name | ascii_downcase)) | select(.key != "org.opencontainers.image.title" or .value != $exempt) | "\(.key)=\(.value)"' <<< "$config")
  if [[ -z "$retired_labels" ]]; then
    ok "${platform}: no LABEL names ${FORK_RETIRED_PRODUCT}"
  else
    problem "${platform}: LABEL names ${FORK_RETIRED_PRODUCT}: ${retired_labels}"
  fi

  upstream_labels=$(jq -r '.config.Labels // {} | to_entries[] | select(.value | test("immich-app"; "i")) | "\(.key)=\(.value)"' <<< "$config")
  if [[ -z "$upstream_labels" ]]; then
    ok "${platform}: no LABEL names immich-app"
  else
    problem "${platform}: LABEL names immich-app: ${upstream_labels}"
  fi
  vendor=$(jq -r '.config.Labels["org.opencontainers.image.vendor"] // ""' <<< "$config")
  if grep -qiE 'immich|futo' <<< "$vendor"; then
    problem "${platform}: vendor label '${vendor}' names upstream"
  else
    ok "${platform}: vendor label '${vendor}'"
  fi

  slsa=$(jq -c --arg platform "$platform" '.[$platform].SLSA // empty' <<< "$provenance")
  if [[ -z "$slsa" ]]; then
    problem "${platform}: no provenance attestation"
  else
    vcs=$(jq -c '.runDetails.metadata.buildkit_metadata.vcs // .metadata["https://mobyproject.org/buildkit@v1#metadata"].vcs // {}' <<< "$slsa")
    vcs_revision=$(jq -r '.revision // empty' <<< "$vcs")
    vcs_source=$(jq -r '.source // empty' <<< "$vcs")
    builder=$(jq -r '.runDetails.builder.id // .builder.id // empty' <<< "$slsa")
    if [[ "$vcs_revision" == "$EXPECTED_COMMIT" && "${vcs_source%.git}" == "$repository_url" ]]; then
      ok "${platform}: provenance names ${vcs_source} at ${vcs_revision}"
    else
      problem "${platform}: provenance names '${vcs_source}' at '${vcs_revision}'"
    fi
    if [[ "$builder" == "${repository_url}/actions/runs/${EXPECTED_RUN_ID}/"* ]]; then
      ok "${platform}: provenance builder ${builder}"
    else
      problem "${platform}: provenance builder '${builder}'"
    fi
  fi
  spdx=$(jq -c --arg platform "$platform" '.[$platform].SPDX // empty | select(type == "object" and length > 0)' <<< "$sbom")
  if [[ -z "$spdx" ]]; then
    problem "${platform}: no SBOM attestation"
    continue
  fi
  ok "${platform}: SBOM attestation present"
  namespace=$(jq -r '.documentNamespace // ""' <<< "$spdx")
  predicate_type="https://spdx.dev/Document/v$(jq -r '.spdxVersion // "" | ltrimstr("SPDX-")' <<< "$spdx")"
  if ! attestations=$(retry gh attestation verify "oci://${reference}" -R "$EXPECTED_REPOSITORY" --signer-workflow "$signer_workflow" \
    --predicate-type "$predicate_type" --limit 100 --format json 2> "${scratch}/gh-errors"); then
    problem "${platform}: SBOM attestation ${predicate_type} by ${signer_workflow} could not be verified: $(last_error "${scratch}/gh-errors")"
  elif jq -e --arg image "$image" --arg subject "${image#*/}" --arg digest "${digest#sha256:}" --arg namespace "$namespace" \
    'any(.[].verificationResult.statement; .predicate.documentNamespace == $namespace and
      any(.subject[]; (.name == $image or .name == $subject) and .digest.sha256 == $digest))' <<< "$attestations" > /dev/null; then
    ok "${platform}: SBOM attestation ${predicate_type} by ${signer_workflow} names ${reference}"
  else
    problem "${platform}: no SBOM attestation ${predicate_type} by ${signer_workflow} of ${reference} contains ${namespace}"
  fi
done

while IFS= read -r pair; do
  [[ -n "$pair" ]] || continue
  key=${pair%%=*}
  actual=$(jq -r --arg key "$key" '.annotations[$key] // "<missing>"' <<< "$manifest")
  if [[ "$actual" == "${pair#*=}" ]]; then
    ok "index: annotation ${key}"
  else
    problem "index: annotation ${key}='${actual}', expected '${pair#*=}'"
  fi
done <<< "$EXPECTED_LABELS"

index_title=$(jq -r '.annotations["org.opencontainers.image.title"] // ""' <<< "$manifest")
exempt_annotation=''
case "$(title_kind "$index_title" "${ACCEPT_PRE_RENAME_TITLE:-false}")" in
  current) ok "index: title '${index_title}' names ${FORK_PRODUCT}" ;;
  pre-rename)
    exempt_annotation=$index_title
    ok "index: title '${index_title}' is the unchanged title of a release built before the rename"
    ;;
  *) problem "index: title '${index_title}' does not start with ${FORK_PRODUCT}" ;;
esac
retired_annotations=$(jq -r --arg name "$FORK_RETIRED_PRODUCT" --arg exempt "$exempt_annotation" '.annotations // {} | to_entries[] | select(.value | ascii_downcase | contains($name | ascii_downcase)) | select(.key != "org.opencontainers.image.title" or .value != $exempt) | "\(.key)=\(.value)"' <<< "$manifest")
if [[ -z "$retired_annotations" ]]; then
  ok "index: no annotation names ${FORK_RETIRED_PRODUCT}"
else
  problem "index: annotation names ${FORK_RETIRED_PRODUCT}: ${retired_annotations}"
fi

if signatures=$(retry cosign verify --certificate-identity-regexp "$identity_regexp" --certificate-oidc-issuer "$oidc_issuer" \
  "$reference" 2> "${scratch}/cosign-errors"); then
  signed_by=$(jq -r 'first(.[]?.optional.Subject // empty)' <<< "$signatures" 2> /dev/null || true)
  ok "cosign signature of ${reference} by ${signed_by:-an identity matching ${identity_regexp}}"
else
  problem "no cosign signature by ${server_url}/${signer_workflow}@refs/(heads|tags)/ from ${oidc_issuer}: $(last_error "${scratch}/cosign-errors")"
fi

repository_path=${image#*/}
registry=${image%%/*}
scope="repository:${repository_path}:pull"
if [[ -n "${REGISTRY_TOKEN:-}" ]]; then
  token=$(retry curl -fsS -u "${REGISTRY_USER:-token}:${REGISTRY_TOKEN}" "https://${registry}/token?scope=${scope}" | jq -r .token)
else
  token=$(retry curl -fsS "https://${registry}/token?scope=${scope}" | jq -r .token)
fi

tag_digest() {
  RETRY_ATTEMPTS=3 registry_tag_digest "$registry" "$repository_path" "$token" "$1"
}

for tag in $EXPECTED_TAGS; do
  if ! actual=$(tag_digest "$tag"); then
    problem "tag ${tag} could not be read: ${actual}"
  elif [[ "$actual" == "$digest" ]]; then
    ok "tag ${tag} -> ${digest}"
  else
    problem "tag ${tag} points at '${actual:-nothing}'"
  fi
done

for tag in $PROMOTED_TAGS; do
  if grep -qxF "$tag" <<< "$(tr ' ' '\n' <<< "$EXPECTED_TAGS")"; then
    continue
  fi
  if ! actual=$(tag_digest "$tag"); then
    problem "${tag} could not be read, so it is unknown whether this build moved it: ${actual}"
  elif [[ "$actual" == "$digest" ]]; then
    problem "${tag} points at this build, which should not move it"
  else
    ok "${tag} not moved to this build (${actual:-absent})"
  fi
done

headers="${scratch}/headers"
all_tags=''
next="/v2/${repository_path}/tags/list?n=1000"
pages=0
while [[ -n "$next" ]]; do
  page=$(retry curl -fsS -D "$headers" -H "Authorization: Bearer ${token}" "https://${registry}${next}")
  all_tags+=$(jq -r '.tags[]?' <<< "$page")$'\n'
  next=$(sed -nE 's/^[Ll]ink: *<([^>]+)>.*rel="?next"?.*/\1/p' "$headers" | tr -d '\r')
  pages=$((pages + 1))
  if [[ "$pages" -gt 100 ]]; then
    problem "registry: more than 100 pages of tags"
    break
  fi
done
all_tags=$(awk 'NF' <<< "$all_tags")
bad_tags=''
while IFS= read -r tag; do
  [[ -n "$tag" ]] || continue
  if is_foreign_tag "$tag"; then
    bad_tags+="${tag} "
  fi
done <<< "$all_tags"
if [[ -z "$bad_tags" ]]; then
  ok "registry: $(grep -c . <<< "$all_tags") tags in ${pages} page(s), none looks like an upstream release or a foreign channel"
else
  problem "registry: tags that look like upstream releases or channels this fork does not publish: ${bad_tags}"
fi

if [[ "$problems" -gt 0 ]]; then
  echo "::error::${problems} check(s) failed for ${reference}"
  exit 1
fi
echo "all checks passed for ${reference}"

#!/usr/bin/env bash

registry_tag_digest() {
  local registry=$1 repository_path=$2 token=$3 tag=$4 attempts=${RETRY_ATTEMPTS:-4} response status digest
  local manifest_types='application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json'
  if ! response=$(curl -sS -I --retry "$((attempts - 1))" --retry-all-errors --retry-delay "${RETRY_DELAY:-2}" -w '%{http_code}' \
    -H "Authorization: Bearer ${token}" -H "Accept: ${manifest_types}" \
    "https://${registry}/v2/${repository_path}/manifests/${tag}" 2>&1); then
    echo "error: $(awk 'NF && !/^[0-9][0-9][0-9]$/' <<< "$response" | tail -n 1)"
    return 1
  fi
  status=$(tail -n 1 <<< "$response")
  case "$status" in
    200)
      digest=$(awk 'tolower($1) == "docker-content-digest:" { sub(/\r$/, "", $2); print $2 }' <<< "$response")
      if [[ ! "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
        echo "error: HTTP 200 without a Docker-Content-Digest header"
        return 1
      fi
      echo "$digest"
      ;;
    404) ;;
    *)
      echo "error: HTTP ${status}"
      return 1
      ;;
  esac
}

#!/usr/bin/env bash

set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/copy-release-image.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

old=ghcr.io/allamiro/immich-server-allamiro
new=ghcr.io/allamiro/allamiro-photos-server
commit=6ff897a98bc68a5bea28d924fac63638f6fbbcb3
release="sha256:$(printf 'a%.0s' {1..64})"
other="sha256:$(printf 'b%.0s' {1..64})"

mkdir -p "$work/bin"
cat > "$work/bin/docker" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
state=$STUB_STATE
printf '%s\n' "$*" >> "$state/calls"
[[ "$1 $2" == 'buildx imagetools' ]] || exit 2
case "$3" in
  inspect)
    ref=$4
    format=$6
    if [[ "$ref" == *"${STUB_BROKEN:-<none>}"* ]]; then
      echo "ERROR: unexpected status from HEAD request: 401 Unauthorized" >&2
      exit 1
    fi
    if [[ "$ref" == *"${STUB_FLAKY:-<none>}"* ]] && [[ ! -e "$state/flaked-${ref//[^A-Za-z0-9]/_}" ]]; then
      touch "$state/flaked-${ref//[^A-Za-z0-9]/_}"
      echo "ERROR: failed to do request: Head: read: connection reset by peer" >&2
      exit 1
    fi
    if [[ "$ref" == *@* ]]; then
      digest=${ref#*@}
    else
      digest=$(awk -v ref="$ref" '$1 == ref { print $2 }' "$state/registry")
    fi
    if [[ -z "$digest" ]]; then
      echo "ERROR: ${ref}: not found" >&2
      exit 1
    fi
    case "$format" in
      '{{json .Manifest}}') printf '{"mediaType":"application/vnd.oci.image.index.v1+json","digest":"%s"}\n' "$digest" ;;
      '{{json .Image}}')
        revision=$(awk -v digest="$digest" '$1 == digest { print $2 }' "$state/revisions")
        printf '{"linux/amd64":{"config":{"Labels":{"org.opencontainers.image.revision":"%s"}}},"linux/arm64":{"config":{"Labels":{"org.opencontainers.image.revision":"%s"}}}}\n' "$revision" "$revision"
        ;;
      *) exit 2 ;;
    esac
    ;;
  create)
    shift 3
    targets=()
    while [[ "$1" == --tag ]]; do
      targets+=("$2")
      shift 2
    done
    digest=${1#*@}
    for target in "${targets[@]}"; do
      awk -v ref="$target" '$1 != ref' "$state/registry" > "$state/registry.new"
      mv "$state/registry.new" "$state/registry"
      echo "$target $digest" >> "$state/registry"
    done
    ;;
  *) exit 2 ;;
esac
STUB
chmod +x "$work/bin/docker"

pass() { echo "ok   $*"; }
flunk() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

check() {
  local name=$1 registry=$2 expected_status=$3 expected_output=$4 expected_registry=$5
  shift 5
  local state="$work/$RANDOM$RANDOM" output status=0
  mkdir -p "$state"
  printf '%s' "$registry" > "$state/registry"
  printf '%s %s\n%s %s\n' "$release" "$commit" "$other" 0000000000000000000000000000000000000000 > "$state/revisions"
  : > "$state/calls"
  output=$(env PATH="$work/bin:$PATH" STUB_STATE="$state" RETRY_DELAY=0 TAG=v3.4.2-fork.1 SOURCE_IMAGE="$old" TARGET_IMAGE="$new" \
    EXPECTED_COMMIT="$commit" "$@" bash "$script" 2> "$state/stderr") || status=$?
  local actual_registry
  actual_registry=$(sort "$state/registry")
  if [[ "$status" == "$expected_status" && "$output" == "$expected_output" && "$actual_registry" == "$(sort <<< "$expected_registry")" ]]; then
    pass "$name"
  else
    flunk "${name}: status ${status} (expected ${expected_status}), output '${output}' (expected '${expected_output}'), registry:"
    echo "$actual_registry"
    echo "expected:"
    sort <<< "$expected_registry"
    sed 's/^/  stderr: /' "$state/stderr"
  fi
  if [[ "$expected_status" != 0 ]] && grep -q 'imagetools create' "$state/calls"; then
    flunk "${name}: copied although it failed"
  fi
}

legacy_release="${old}:v3.4.2-fork.1 ${release}
${old}:6ff897a ${release}"

check 'copies release, commit tag and latest' \
  "${legacy_release}
${old}:latest ${release}
" 0 $'digest='"$release"$'\ntags=v3.4.2-fork.1 6ff897a latest' \
  "${legacy_release}
${old}:latest ${release}
${new}:v3.4.2-fork.1 ${release}
${new}:6ff897a ${release}
${new}:latest ${release}"

check 'leaves latest when the old name has another latest' \
  "${legacy_release}
${old}:latest ${other}
" 0 $'digest='"$release"$'\ntags=v3.4.2-fork.1 6ff897a' \
  "${legacy_release}
${old}:latest ${other}
${new}:v3.4.2-fork.1 ${release}
${new}:6ff897a ${release}"

check 'never moves a newer latest of the new name' \
  "${legacy_release}
${old}:latest ${release}
${new}:latest ${other}
" 0 $'digest='"$release"$'\ntags=v3.4.2-fork.1 6ff897a' \
  "${legacy_release}
${old}:latest ${release}
${new}:latest ${other}
${new}:v3.4.2-fork.1 ${release}
${new}:6ff897a ${release}"

check 'a rerun keeps everything' \
  "${legacy_release}
${old}:latest ${release}
${new}:v3.4.2-fork.1 ${release}
${new}:6ff897a ${release}
${new}:latest ${release}
" 0 $'digest='"$release"$'\ntags=v3.4.2-fork.1 6ff897a latest' \
  "${legacy_release}
${old}:latest ${release}
${new}:v3.4.2-fork.1 ${release}
${new}:6ff897a ${release}
${new}:latest ${release}"

check 'refuses to move a release tag of the new name' \
  "${legacy_release}
${new}:v3.4.2-fork.1 ${other}
" 1 '' \
  "${legacy_release}
${new}:v3.4.2-fork.1 ${other}"

check 'refuses to move a commit tag of the new name' \
  "${legacy_release}
${new}:6ff897a ${other}
" 1 '' \
  "${legacy_release}
${new}:6ff897a ${other}"

check 'retries a registry read that failed in transit' \
  "${legacy_release}
${old}:latest ${release}
" 0 $'digest='"$release"$'\ntags=v3.4.2-fork.1 6ff897a latest' \
  "${legacy_release}
${old}:latest ${release}
${new}:v3.4.2-fork.1 ${release}
${new}:6ff897a ${release}
${new}:latest ${release}" STUB_FLAKY=:

check 'gives up on a registry read that keeps failing' "${legacy_release}
" 1 '' "${legacy_release}" STUB_BROKEN="$new" RETRY_ATTEMPTS=2

check 'refuses an image built from another commit' \
  "${old}:v3.4.2-fork.1 ${other}
" 1 '' \
  "${old}:v3.4.2-fork.1 ${other}"

check 'refuses a tag the old name does not have' '' 1 '' ''

check 'refuses an upstream release name' "${old}:v3.4.2 ${release}
" 1 '' "${old}:v3.4.2 ${release}" TAG=v3.4.2

check 'refuses a short commit' "${legacy_release}
" 1 '' "${legacy_release}" EXPECTED_COMMIT=6ff897a

check 'refuses the same image as source and target' "${legacy_release}
" 1 '' "${legacy_release}" TARGET_IMAGE="$old"

check 'fails when the new name cannot be read' "${legacy_release}
" 1 '' "${legacy_release}" STUB_BROKEN="$new"

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

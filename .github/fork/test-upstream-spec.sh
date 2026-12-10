#!/usr/bin/env bash

set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/upstream-spec.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

head=0123456789abcdef0123456789abcdef01234567
main_sha=1111111111111111111111111111111111111111
release_sha=2222222222222222222222222222222222222222
tag2_sha=3333333333333333333333333333333333333333
tag10_sha=4444444444444444444444444444444444444444
rc_sha=5555555555555555555555555555555555555555

mkdir -p "$work/bin"
cat > "$work/bin/gh" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == api ]] || exit 2
shift
paginate=false
if [[ "$1" == --paginate ]]; then
  paginate=true
  shift
fi
path=$1
if [[ "$path" == */git/matching-refs/* && "$paginate" != true ]]; then
  echo "stub gh: ${path} listed without --paginate" >&2
  exit 1
fi
case "$path" in
  repos/immich-app/immich/commits/main) echo "$MAIN_SHA" ;;
  repos/immich-app/immich/branches/release/v3.4)
    case "${STUB_BRANCH:-present}" in
      present) echo "$RELEASE_SHA" ;;
      absent) echo 'gh: Branch not found (HTTP 404)' >&2; exit 1 ;;
      broken) echo 'gh: Server Error (HTTP 502)' >&2; exit 1 ;;
    esac
    ;;
  repos/immich-app/immich/git/matching-refs/tags/v3.4.)
    printf 'refs/tags/v3.4.2\nrefs/tags/v3.4.10\nrefs/tags/v3.4.2-rc.1\nrefs/tags/v3.4.11-rc.0\nrefs/tags/v3.4.x\n'
    ;;
  repos/immich-app/immich/commits/v3.4.2) echo "$TAG2_SHA" ;;
  repos/immich-app/immich/commits/v3.4.10) echo "$TAG10_SHA" ;;
  repos/immich-app/immich/commits/v3.4.11-rc.0) echo "$RC_SHA" ;;
  repos/allamiro/immich/git/matching-refs/heads/fork/v) printf 'refs/heads/fork/v3.4\nrefs/heads/fork/v3.4-icon\n' ;;
  repos/allamiro/immich/compare/fork/v3.4...*) echo "${STUB_LINE:-diverged}" ;;
  repos/allamiro/immich/compare/immich-app:v3.4.11-rc.0...*) echo "${STUB_V3411RC:-diverged}" ;;
  repos/allamiro/immich/compare/immich-app:v3.4.10...*) echo "${STUB_V3410:-diverged}" ;;
  repos/allamiro/immich/compare/immich-app:v3.4.2...*) echo "${STUB_V342:-ahead}" ;;
  repos/allamiro/immich/compare/immich-app:v3.4.2-rc.1...*) echo "${STUB_V342RC:-ahead}" ;;
  *) echo "stub gh: unexpected $*" >&2; exit 1 ;;
esac
STUB
chmod +x "$work/bin/gh"

check() {
  local name=$1 expected_status=$2 expected_output=$3 expected_error=$4 output status=0 errors
  shift 4
  output=$(env PATH="$work/bin:$PATH" MAIN_SHA="$main_sha" RELEASE_SHA="$release_sha" TAG2_SHA="$tag2_sha" \
    TAG10_SHA="$tag10_sha" RC_SHA="$rc_sha" HEAD_SHA="$head" REPOSITORY=allamiro/immich "$@" bash "$script" 2> "$work/stderr") ||
    status=$?
  errors=$(cat "$work/stderr")
  if [[ "$status" == "$expected_status" && "$output" == "$expected_output" ]] &&
    { [[ -z "$expected_error" ]] && [[ "$errors" != *::error::* && "$errors" != *unexpected* ]] ||
      [[ -n "$expected_error" && "$errors" == *"::error::${expected_error}"* ]]; }; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: status ${status}, output '${output}', stderr '${errors}'; expected status ${expected_status}, '${expected_output}', error '${expected_error}'"
    failures=$((failures + 1))
  fi
}

spec() {
  printf 'upstream-ref=%s\nupstream-commit=%s\nspec-url=https://raw.githubusercontent.com/immich-app/immich/%s/open-api/immich-openapi-specs.json' "$1" "$2" "$2"
}

check 'main uses upstream main' 0 "$(spec main "$main_sha")" '' LINE=main
check 'a feature branch of main uses upstream main' 0 "$(spec main "$main_sha")" '' LINE=feat/move-duplicates-choice
check 'the stable line uses upstream release/v3.4' 0 "$(spec release/v3.4 "$release_sha")" '' LINE=fork/v3.4
check 'an old patch-named stable line uses its minor release branch' 0 "$(spec release/v3.4 "$release_sha")" '' LINE=fork/v3.4.1
check 'a fork release tag uses its release branch' 0 "$(spec release/v3.4 "$release_sha")" '' LINE=v3.4.2-fork.1
check 'a commit on the stable line uses its release branch' 0 "$(spec release/v3.4 "$release_sha")" '' LINE="$head" STUB_LINE=identical
check 'a branch built on the stable line uses its release branch' 0 "$(spec release/v3.4 "$release_sha")" '' LINE=chore/icon STUB_LINE=ahead
check 'an older stable commit uses its release branch' 0 "$(spec release/v3.4 "$release_sha")" '' LINE="$head" STUB_LINE=behind
check 'a commit of main uses upstream main' 0 "$(spec main "$main_sha")" '' LINE="$head" STUB_LINE=diverged
check 'without the release branch the highest contained tag' 0 "$(spec v3.4.2 "$tag2_sha")" '' LINE=fork/v3.4 STUB_BRANCH=absent
check 'a higher contained tag wins by number' 0 "$(spec v3.4.10 "$tag10_sha")" '' LINE=fork/v3.4 STUB_BRANCH=absent STUB_V3410=identical
check 'a contained prerelease tag is a candidate' 0 "$(spec v3.4.11-rc.0 "$rc_sha")" '' \
  LINE=v3.4.11-rc.0-fork.1 STUB_BRANCH=absent STUB_V3411RC=ahead STUB_V3410=ahead
check 'a release wins over its own prerelease' 0 "$(spec v3.4.2 "$tag2_sha")" '' LINE=fork/v3.4 STUB_BRANCH=absent
check 'no contained tag fails' 1 '' 'Upstream has no release/v3.4 branch and no v3.4.* tag contained' \
  LINE=fork/v3.4 STUB_BRANCH=absent STUB_V342=behind STUB_V342RC=behind
check 'a broken branch lookup fails instead of falling back' 1 '' 'Could not read upstream release/v3.4.' LINE=fork/v3.4 STUB_BRANCH=broken
check 'a short head commit fails' 1 '' "Commit '0123456' is not a full SHA." LINE=main HEAD_SHA=0123456
check 'a malformed upstream main commit fails' 1 '' "Upstream main resolved to 'abc', not a commit." LINE=main MAIN_SHA=abc
check 'a malformed release branch commit fails' 1 '' "Upstream release/v3.4 resolved to 'abc', not a commit." LINE=fork/v3.4 RELEASE_SHA=abc

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

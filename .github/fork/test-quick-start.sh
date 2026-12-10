#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
script="${here}/quick-start.sh"
fixtures="${here}/testdata/quick-start"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0
fence=$(printf '\140\140\140')

pass() { echo "ok   $*"; }
flunk() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

shorten() {
  local text=${1//${work}\//}
  tr '\n' ' ' <<< "$text"
}

fresh() {
  rm -rf "${work}/case"
  mkdir "${work}/case"
  cp "${fixtures}/README.md" "${fixtures}/FORK.md" "${work}/case/"
  readme="${work}/case/README.md"
  fork="${work}/case/FORK.md"
}

expected_for() {
  local file=$1 tag=$2 base=$3
  sed -e "s|^\(  image: ghcr\.io/allamiro/allamiro-photos-server:\)v3\.4\.2-fork\.1\$|\1${tag}|" \
    -e "s|^IMMICH_VERSION=v3\.4\.2\$|IMMICH_VERSION=${base}|" "${fixtures}/${file}"
}

expect_rewrite() {
  local name=$1 tag=$2 base=$3
  fresh
  if ! output=$("$script" "$tag" "$readme" "$fork" 2>&1); then
    flunk "${name}: refused: ${output}"
    return
  fi
  local file
  for file in README.md FORK.md; do
    if ! diff -u <(expected_for "$file" "$tag" "$base") "${work}/case/${file}" > "${work}/diff"; then
      flunk "${name}: ${file} differs from the expected rewrite: $(cat "${work}/diff")"
      return
    fi
  done
  pass "${name}: $(shorten "$output")"
}

expect_unchanged() {
  local name=$1 expected_message=$2
  shift 2
  local before_readme before_fork
  before_readme=$(cat "$readme")
  before_fork=$(cat "$fork")
  if ! output=$("$script" "$@" 2>&1); then
    flunk "${name}: refused: ${output}"
  elif [[ "$(cat "$readme")" != "$before_readme" || "$(cat "$fork")" != "$before_fork" ]]; then
    flunk "${name}: changed a file: ${output}"
  elif ! grep -qF "$expected_message" <<< "$output"; then
    flunk "${name}: output lacks '${expected_message}': ${output}"
  else
    pass "${name}: $(shorten "$output")"
  fi
}

expect_refusal() {
  local name=$1 expected_message=$2
  shift 2
  local before_readme before_fork
  before_readme=$(cat "$readme")
  before_fork=$(cat "$fork")
  if output=$("$script" "$@" 2>&1); then
    flunk "${name}: accepted: ${output}"
  elif [[ "$(cat "$readme")" != "$before_readme" || "$(cat "$fork")" != "$before_fork" ]]; then
    flunk "${name}: refused but changed a file: ${output}"
  elif ! grep -qF "$expected_message" <<< "$output"; then
    flunk "${name}: message lacks '${expected_message}': ${output}"
  else
    pass "${name}: $(shorten "$output")"
  fi
}

expect_rewrite "next build of the same base" v3.4.2-fork.2 v3.4.2
expect_rewrite "new upstream base" v3.5.0-fork.1 v3.5.0
expect_rewrite "two-digit build number" v3.4.2-fork.10 v3.4.2

fresh
"$script" v3.5.0-fork.1 "$readme" "$fork" > /dev/null
expect_unchanged "second run with the same tag" "already points at v3.5.0-fork.1" v3.5.0-fork.1 "$readme" "$fork"
expect_unchanged "older release" "keeps v3.5.0-fork.1, which is newer than v3.4.2-fork.3" v3.4.2-fork.3 "$readme" "$fork"

fresh
"$script" v3.4.2-fork.10 "$readme" "$fork" > /dev/null
expect_unchanged "build 9 after build 10" "keeps v3.4.2-fork.10, which is newer than v3.4.2-fork.9" v3.4.2-fork.9 "$readme" "$fork"

fresh
expect_unchanged "fixtures already current" "already points at v3.4.2-fork.1" v3.4.2-fork.1 "$readme" "$fork"

fresh
sed -i.bak 's/^IMMICH_VERSION=v3\.4\.2$/IMMICH_VERSION=v3.4.1/' "$readme"
"$script" v3.4.2-fork.1 "$readme" "$fork" > /dev/null
if diff -q "${fixtures}/README.md" "$readme" > /dev/null; then
  pass "a wrong IMMICH_VERSION is set back to the base of the current release"
else
  flunk "a wrong IMMICH_VERSION is set back to the base of the current release"
fi

for tag in v3.4.2 v3.4.2-rc.1-fork.1 v3.4.2-pre-fork.1 3.4.2-fork.1 v3.4.2-fork.1x latest edge ''; do
  fresh
  expect_refusal "tag '${tag}'" "is not a stable fork release tag" "$tag" "$readme" "$fork"
done

fresh
expect_refusal "no files" "Usage:" v3.4.2-fork.2
expect_refusal "missing file" "does not exist" v3.4.2-fork.2 "$readme" "${work}/case/missing.md"

broken() {
  local name=$1 message=$2 sed_script=$3
  fresh
  sed -i.bak "$sed_script" "$fork"
  rm -f "${fork}.bak"
  expect_refusal "$name" "$message" v3.4.2-fork.2 "$readme" "$fork"
}

broken "no Quick start heading" "has 0 headings '## Quick start'" 's/^## Quick start$/## Getting started/'
broken "two Quick start headings" "has 2 headings '## Quick start'" 's/^## Verifying an image$/## Quick start/'
broken "image line outside a fenced block" "has 0 server image lines" "/^${fence}yaml\$/,/^${fence}\$/{/^${fence}/d;}"
broken "two image lines" "has 2 server image lines" 's/^immich-server:$/  image: ghcr.io\/allamiro\/allamiro-photos-server:v3.4.2-fork.1/'
broken "image of another name" "has 0 server image lines" 's/allamiro-photos-server:v3\.4\.2/immich-server-allamiro:v3.4.2/'
broken "floating tag in the image line" "has 0 server image lines" 's/allamiro-photos-server:v3\.4\.2-fork\.1$/allamiro-photos-server:latest/'
broken "no IMMICH_VERSION line" "has 0 IMMICH_VERSION lines" '/^IMMICH_VERSION=/d'
broken "IMMICH_VERSION with a fork suffix" "has 0 IMMICH_VERSION lines" 's/^IMMICH_VERSION=v3\.4\.2$/IMMICH_VERSION=v3.4.2-fork.1/'
fresh
echo "$fence" >> "$fork"
expect_refusal "unclosed fenced block" "fenced block that is not closed" v3.4.2-fork.2 "$readme" "$fork"

readme_source="${here}/../README.md"
fork_source="${here}/../../FORK.md"
if [[ -f "$readme_source" && -f "$fork_source" ]]; then
  mkdir "${work}/repository"
  cp "$readme_source" "${work}/repository/README.md"
  cp "$fork_source" "${work}/repository/FORK.md"
  current=$(sed -n 's|^  image: ghcr\.io/allamiro/allamiro-photos-server:\(v[0-9.]*-fork\.[0-9]*\)$|\1|p' "$readme_source" | head -n 1)
  if [[ -z "$current" ]]; then
    flunk "repository files: .github/README.md has no image line to read the current release from"
  elif ! output=$("$script" "$current" "${work}/repository/README.md" "${work}/repository/FORK.md" 2>&1) ||
    ! cmp -s "$readme_source" "${work}/repository/README.md" || ! cmp -s "$fork_source" "${work}/repository/FORK.md"; then
    flunk "repository files: README.md and FORK.md do not both point at ${current} with its base: ${output}"
  elif ! output=$("$script" v999.0.0-fork.1 "${work}/repository/README.md" "${work}/repository/FORK.md" 2>&1); then
    flunk "repository files: refused: ${output}"
  elif [[ $(diff "$readme_source" "${work}/repository/README.md" | grep -c '^>') != 2 ||
    $(diff "$fork_source" "${work}/repository/FORK.md" | grep -c '^>') != 2 ]]; then
    flunk "repository files: the rewrite did not change exactly two lines in each file"
  else
    pass "repository files: both point at ${current}, and a new release rewrites two lines in each"
  fi
else
  echo "skip repository files: this checkout has no .github/README.md"
fi

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} quick start test(s) failed"
  exit 1
fi
echo "all quick start tests passed"

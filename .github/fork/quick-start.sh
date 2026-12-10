#!/usr/bin/env bash
set -euo pipefail

fail() {
  echo "::error::$*" >&2
  exit 1
}

[[ $# -ge 2 ]] || fail "Usage: $(basename "$0") vX.Y.Z-fork.N FILE..."
tag=$1
shift
[[ "$tag" =~ ^v([0-9]+\.[0-9]+\.[0-9]+)-fork\.[0-9]+$ ]] ||
  fail "'${tag}' is not a stable fork release tag vX.Y.Z-fork.N."
base="v${BASH_REMATCH[1]}"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

read_quick_start() {
  awk -v tag="$tag" -v base="$base" -v out="$2" '
    BEGIN {
      image_pattern = "^ *image: ghcr\\.io/allamiro/allamiro-photos-server:v[0-9]+\\.[0-9]+\\.[0-9]+-fork\\.[0-9]+$"
      version_pattern = "^IMMICH_VERSION=v[0-9]+\\.[0-9]+\\.[0-9]+$"
    }
    /^```/ {
      fenced = !fenced
      print > out
      next
    }
    !fenced && /^##? / {
      inside = ($0 == "## Quick start")
      headings += inside
    }
    inside && fenced && $0 ~ image_pattern {
      images++
      current = $0
      sub(/^.*:/, "", current)
      sub(/:v[^:]*$/, ":" tag)
    }
    inside && fenced && $0 ~ version_pattern {
      versions++
      current_version = substr($0, length("IMMICH_VERSION=") + 1)
      $0 = "IMMICH_VERSION=" base
    }
    {
      print > out
    }
    END {
      printf "%d %d %d %d %s %s\n", headings, images, versions, fenced, current, current_version
    }
  ' "$1"
}

files=("$@")
newer=''
for index in "${!files[@]}"; do
  file=${files[$index]}
  [[ -f "$file" ]] || fail "${file} does not exist."
  read -r headings images versions unclosed current current_version <<< "$(read_quick_start "$file" "${work}/${index}")"
  [[ "$headings" == 1 ]] || fail "${file} has ${headings} headings '## Quick start', expected 1."
  [[ "$unclosed" == 0 ]] || fail "${file} has a fenced block that is not closed."
  [[ "$images" == 1 ]] ||
    fail "${file} has ${images} server image lines in the fenced blocks under '## Quick start', expected 1."
  [[ "$versions" == 1 ]] ||
    fail "${file} has ${versions} IMMICH_VERSION lines in the fenced blocks under '## Quick start', expected 1."
  if [[ "$current" != "$tag" && "$(printf '%s\n%s\n' "$current" "$tag" | sort -V | tail -n 1)" == "$current" ]]; then
    [[ "$current_version" == "${current%-fork.*}" ]] ||
      fail "${file} points at ${current} with IMMICH_VERSION=${current_version}, expected ${current%-fork.*}; fix it by hand, it is newer than ${tag}."
    newer+="${file} points at ${current}. "
  fi
done

if [[ -n "$newer" ]]; then
  echo "Nothing changed: ${newer}That is newer than ${tag}."
  exit 0
fi

for index in "${!files[@]}"; do
  if cmp -s "${files[$index]}" "${work}/${index}"; then
    echo "${files[$index]}: already points at ${tag}"
  else
    cat "${work}/${index}" > "${files[$index]}"
    echo "${files[$index]}: now points at ${tag} with IMMICH_VERSION=${base}"
  fi
done

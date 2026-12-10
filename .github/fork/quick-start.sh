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
      $0 = "IMMICH_VERSION=" base
    }
    {
      print > out
    }
    END {
      printf "%d %d %d %d %s\n", headings, images, versions, fenced, current
    }
  ' "$1"
}

files=("$@")
outputs=()
for index in "${!files[@]}"; do
  file=${files[$index]}
  [[ -f "$file" ]] || fail "${file} does not exist."
  output="${work}/${index}"
  read -r headings images versions unclosed current <<< "$(read_quick_start "$file" "$output")"
  [[ "$headings" == 1 ]] || fail "${file} has ${headings} headings '## Quick start', expected 1."
  [[ "$unclosed" == 0 ]] || fail "${file} has a fenced block that is not closed."
  [[ "$images" == 1 ]] ||
    fail "${file} has ${images} server image lines in the fenced blocks under '## Quick start', expected 1."
  [[ "$versions" == 1 ]] ||
    fail "${file} has ${versions} IMMICH_VERSION lines in the fenced blocks under '## Quick start', expected 1."
  newest=$(printf '%s\n%s\n' "$current" "$tag" | sort -V | tail -n 1)
  if [[ "$current" != "$tag" && "$newest" == "$current" ]]; then
    echo "${file}: keeps ${current}, which is newer than ${tag}"
    outputs+=('')
  elif cmp -s "$file" "$output"; then
    echo "${file}: already points at ${tag}"
    outputs+=('')
  else
    outputs+=("$output")
  fi
done

for index in "${!files[@]}"; do
  if [[ -n "${outputs[$index]}" ]]; then
    cat "${outputs[$index]}" > "${files[$index]}"
    echo "${files[$index]}: now points at ${tag} with IMMICH_VERSION=${base}"
  fi
done

#!/usr/bin/env bash

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cli="${root}/web/src/lib/fork/i18n-brand/cli.ts"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

overlay() {
  cat > "$work/overlay.json" << JSON
{
  "brand": "Allamiro Photos",
  "token": "Immich",
  "keys": ["welcome_to_immich", "upload_to_immich"${2:-}],
  "keepUpstreamKeys": ["admin.backups_hide_reminder_description", "maintenance_restore_source_futo_backups"],
  "suffixSeparators": { "de": ["-"] },
  "overrides": {
    "cs": { "welcome_to_immich": { "upstream": "${1:-Vítejte v Immichi}", "value": "Vítejte v Allamiro Photos" } }
  }
}
JSON
}

locales() {
  rm -rf "$work/i18n"
  mkdir -p "$work/i18n"
  printf '{"buy": "Purchase Immich", "upload_to_immich": "Upload to Immich", "welcome_to_immich": "Welcome to Immich"}\n' \
    > "$work/i18n/en.json"
  printf '{"upload_to_immich": "Auf Immich-Server hochladen", "welcome_to_immich": "Willkommen bei Immich"}\n' \
    > "$work/i18n/de.json"
  printf '{"upload_to_immich": "Nahrát do Immich", "welcome_to_immich": "Vítejte v Immichi"}\n' > "$work/i18n/cs.json"
}

check() {
  local name=$1 expected_status=$2 expected_output=$3 output status=0
  shift 3
  output=$(node "$cli" "$@" 2>&1) || status=$?
  if [[ "$status" == "$expected_status" && "$output" == *"$expected_output"* ]]; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: status ${status}, output '${output}'; expected status ${expected_status} and '${expected_output}'"
    failures=$((failures + 1))
  fi
}

check_value() {
  local name=$1 file=$2 key=$3 expected=$4 actual
  actual=$(node -e 'console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]])' \
    "$file" "$key")
  if [[ "$actual" == "$expected" ]]; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: ${key} is '${actual}', expected '${expected}'"
    failures=$((failures + 1))
  fi
}

locales
overlay
check 'a fitting overlay passes' 0 '2 keys in 3 locales name Allamiro Photos: 5 values derived from upstream, 1 from overrides.' \
  check "$work/i18n" "$work/overlay.json"

check 'write brands every locale' 0 '' write "$work/i18n" "$work/out" "$work/overlay.json"
check_value 'the English value is derived' "$work/out/en.json" welcome_to_immich 'Welcome to Allamiro Photos'
check_value 'a kept suffix is derived' "$work/out/de.json" upload_to_immich 'Auf Allamiro Photos-Server hochladen'
check_value 'an override is applied' "$work/out/cs.json" welcome_to_immich 'Vítejte v Allamiro Photos'
check_value 'other strings keep the name' "$work/out/en.json" buy 'Purchase Immich'

printf '{"buy": "Purchase Immich", "welcome_to_immich": "Welcome to Immich"}\n' > "$work/i18n/en.json"
check 'a key deleted upstream fails' 1 'en/upload_to_immich: no longer exists in en.json upstream' \
  check "$work/i18n" "$work/overlay.json"
check 'write fails too and leaves no output' 1 'en/upload_to_immich' write "$work/i18n" "$work/failed" "$work/overlay.json"
if [[ -e "$work/failed" ]]; then
  echo "FAIL a failed write left ${work}/failed behind"
  failures=$((failures + 1))
fi

locales
overlay 'Vítej v Immichi'
check 'an override of a reworded value fails' 1 'cs/welcome_to_immich: upstream changed the text' \
  check "$work/i18n" "$work/overlay.json"

overlay
printf '{"upload_to_immich": "Nahrát do Immiche", "welcome_to_immich": "Vítejte v Immichi"}\n' > "$work/i18n/cs.json"
check 'a new inflected value fails' 1 'cs/upload_to_immich: "Nahrát do Immiche" has no bare Immich' \
  check "$work/i18n" "$work/overlay.json"

locales
rm "$work/i18n/cs.json"
check 'overrides of a deleted locale fail' 1 'cs: has overrides but cs.json no longer exists' \
  check "$work/i18n" "$work/overlay.json"

locales
overlay 'Vítejte v Immichi' ', "maintenance_restore_source_futo_backups"'
check 'a FUTO Backups key in the overlay fails' 1 'maintenance_restore_source_futo_backups: is listed in keepUpstreamKeys' \
  check "$work/i18n" "$work/overlay.json"

check 'the repository overlay fits the repository translations' 0 'name Allamiro Photos' check "${root}/i18n"

plugin() {
  local name=$1 expected=$2 id=$3 code=$4 result
  result=$(printf '%s' "$code" | (cd "${root}/web" && node --input-type=module -e '
    const { readFileSync } = await import("node:fs");
    const { forkI18nBrand } = await import("#lib/fork/i18n-brand/vite-plugin.ts");
    const result = forkI18nBrand().transform(readFileSync(0, "utf8"), process.argv[1]);
    console.log(result === null ? "ignored" : JSON.parse(result.code).welcome_to_immich);
  ' "$id") 2>&1)
  if [[ "$result" == "$expected" ]]; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: '${result}', expected '${expected}'"
    failures=$((failures + 1))
  fi
}

futo="${root}/web/node_modules/@futo-org/backups-orchestrator-ui/dist/locales"
plugin 'the web build brands a locale file' 'Welcome to Allamiro Photos' "${root}/i18n/en.json" "$(cat "${root}/i18n/en.json")"
plugin 'the web build leaves the FUTO Backups messages alone' ignored "${futo}/en.js" 'export const messages = "Immich";'
plugin 'the web build leaves JSON outside i18n alone' ignored "${futo}/en.json" '{"welcome_to_immich": "Immich"}'

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

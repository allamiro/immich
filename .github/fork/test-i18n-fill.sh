#!/usr/bin/env bash

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cli="${root}/web/src/lib/fork/i18n-fill/cli.ts"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

hash_english() {
  (cd "${root}/web" && node --input-type=module -e '
    const { hashEnglish } = await import("#lib/fork/i18n-fill/i18n-fill.ts");
    console.log(hashEnglish(process.argv[1]));
  ' "$1")
}

save=$(hash_english 'Save')
effort=$(hash_english 'Effort')
people='{count, plural, one {# person} other {# people}}'
people_hash=$(hash_english "$people")
welcome=$(hash_english 'Welcome to Immich')

locales() {
  rm -rf "$work/i18n"
  mkdir -p "$work/i18n"
  printf '{"admin": {"backups": "Backups", "effort": "Effort"}, "people_count": "%s", "save": "Save", "welcome_to_immich": "Welcome to Immich"}\n' \
    "$people" > "$work/i18n/en.json"
  printf '{"admin": {"backups": "Backups"}, "save": "Speichern"}\n' > "$work/i18n/de.json"
  printf '{"save": ""}\n' > "$work/i18n/pl.json"
}

fill() {
  rm -rf "$work/fill"
  mkdir -p "$work/fill/locales"
  printf '%s\n' "$1" > "$work/fill/locales/pl.json"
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
  actual=$(node -e '
    const messages = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    console.log(process.argv[2].split(".").reduce((value, part) => value?.[part], messages));
  ' "$file" "$key")
  if [[ "$actual" == "$expected" ]]; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: ${key} is '${actual}', expected '${expected}'"
    failures=$((failures + 1))
  fi
}

fitting="{
  \"admin.effort\": {\"english\": \"${effort}\", \"value\": \"Nakład\"},
  \"people_count\": {\"english\": \"${people_hash}\", \"value\": \"{count, plural, one {# osoba} few {# osoby} many {# osób} other {# osoby}}\"},
  \"save\": {\"english\": \"${save}\", \"value\": \"Zapisz\"},
  \"welcome_to_immich\": {\"english\": \"${welcome}\", \"value\": \"Witamy w Immich\"}
}"

locales
fill "$fitting"
check 'a fitting fill passes' 0 '4 strings that upstream has not translated are filled in 1 locales.' \
  check "$work/i18n" "$work/fill"

check 'write fills every locale' 0 'Filled 1 locales' write "$work/i18n" "$work/out" "$work/fill"
check_value 'a missing text is filled' "$work/out/pl.json" admin.effort 'Nakład'
check_value 'an empty text is filled' "$work/out/pl.json" save 'Zapisz'
check_value 'a locale without a fill file is copied' "$work/out/de.json" save 'Speichern'
check_value 'English is copied' "$work/out/en.json" save 'Save'

printf '{"admin": {"effort": "Wysiłek"}, "save": "Zachowaj"}\n' > "$work/i18n/pl.json"
check 'texts that upstream translated since are reported' 0 \
  'pl: upstream now translates 2 filled keys and its text is used, so they can be removed: admin.effort, save' \
  check "$work/i18n" "$work/fill"
check 'write succeeds with them' 0 '' write "$work/i18n" "$work/out" "$work/fill"
check_value 'the text of upstream wins' "$work/out/pl.json" save 'Zachowaj'
check_value 'the text of upstream wins in a group' "$work/out/pl.json" admin.effort 'Wysiłek'

locales
sed -i.bak 's/"save": "Save"/"save": "Save changes"/' "$work/i18n/en.json"
rm "$work/i18n/en.json.bak"
check 'a reworded English text is reported' 0 'pl: the English text of 1 filled keys changed, so the app shows English until they are translated again: save' \
  check "$work/i18n" "$work/fill"
check 'write succeeds with it' 0 '' write "$work/i18n" "$work/out" "$work/fill"
check_value 'the outdated translation is not used' "$work/out/pl.json" save ''

locales
fill "{\"gone\": {\"english\": \"${save}\", \"value\": \"Zapisz\"}}"
check 'an unknown key is reported' 0 'pl: 1 filled keys are not in en.json, so they can be removed: gone' check "$work/i18n" "$work/fill"

fill "{\"people_count\": {\"english\": \"${people_hash}\", \"value\": \"{number} osób\"}}"
check 'another placeholder fails' 1 'has the placeholders number, but English has count' check "$work/i18n" "$work/fill"

fill "{\"people_count\": {\"english\": \"${people_hash}\", \"value\": \"{count, plural, two {# osoby} other {# osób}}\"}}"
check 'a plural form the language does not have fails' 1 'gives {count} the form two' check "$work/i18n" "$work/fill"

fill "{\"people_count\": {\"english\": \"${people_hash}\", \"value\": \"{count, plural, other {# osób}\"}}"
check 'broken syntax fails' 1 'is not a valid message' check "$work/i18n" "$work/fill"

fill "{\"save\": {\"english\": \"${save}\", \"value\": \"<b>Zapisz</b>\"}}"
check 'another tag fails' 1 'has the tags b, but English has none' check "$work/i18n" "$work/fill"

fill "{\"welcome_to_immich\": {\"english\": \"${welcome}\", \"value\": \"Witamy w Immichu\"}}"
check 'a name the brand overlay cannot replace fails' 1 'has no bare Immich' check "$work/i18n" "$work/fill"

fill "{\"admin.backups\": {\"english\": \"$(hash_english 'Backups')\", \"value\": \"Kopie\"}}"
check 'a FUTO Backups key fails' 1 'pl/admin.backups: is listed in keepUpstreamKeys' check "$work/i18n" "$work/fill"
check 'write succeeds with it' 0 '' write "$work/i18n" "$work/out" "$work/fill"
check_value 'the FUTO Backups text is not filled' "$work/out/pl.json" admin.backups undefined

fill "$fitting"
rm "$work/i18n/pl.json"
check 'a fill of a deleted locale is reported' 0 'pl: pl.json does not exist' check "$work/i18n" "$work/fill"

check 'the repository fill fits the repository translations' 0 'strings that upstream has not translated are filled' \
  check "${root}/i18n"

plugin() {
  local name=$1 expected=$2 id=$3 code=$4 key=${5:-} result
  result=$(printf '%s' "$code" | (cd "${root}/web" && node --input-type=module -e '
    const { readFileSync } = await import("node:fs");
    const { forkI18nFill } = await import("#lib/fork/i18n-fill/vite-plugin.ts");
    const { forkI18nBrand } = await import("#lib/fork/i18n-brand/vite-plugin.ts");
    const id = process.argv[1];
    const filled = forkI18nFill().transform(readFileSync(0, "utf8"), id);
    const branded = filled && forkI18nBrand().transform(filled.code, id);
    const messages = branded ? JSON.parse(branded.code) : {};
    const named = Object.values(messages).some((value) => typeof value === "string" && value.includes("Allamiro Photos"));
    console.log(branded ? (process.argv[2] ? messages[process.argv[2]] : named ? "named" : "not named") : "ignored");
  ' "$id" "$key") 2>&1)
  if [[ "$result" == "$expected" ]]; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: '${result}', expected '${expected}'"
    failures=$((failures + 1))
  fi
}

futo="${root}/web/node_modules/@futo-org/backups-orchestrator-ui/dist/locales"
plugin 'the web build fills a locale file before it is branded' named \
  "${root}/i18n/fa.json" '{}'
plugin 'the web build keeps a text of upstream' 'Allamiro Photos: upstream' \
  "${root}/i18n/fa.json" '{"passkeys_on_server": "Immich: upstream"}' passkeys_on_server
plugin 'the web build leaves English alone' ignored "${root}/i18n/en.json" '{}'
plugin 'the web build leaves the FUTO Backups messages alone' ignored "${futo}/fa.js" 'export const messages = {};'

if [[ "$failures" -gt 0 ]]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "all cases passed"

#!/usr/bin/env bash

set -euo pipefail

helper="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/resolve-conflicts.sh"
work=$(mktemp -d)
trap '[[ -n "${KEEP:-}" ]] || rm -rf "$work"' EXIT
failures=0

mkdir -p "${work}/bin"
cat > "${work}/bin/gh" << 'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1 $2" == 'pr view' ]] || { echo "stub gh: unexpected $*" >&2; exit 1; }
line=$(awk -v n="$3" '$1 == n' "$STUB_PRS")
[[ -n "$line" ]] || { echo "HTTP 404" >&2; exit 1; }
read -r _ state base oid <<< "$line"
echo "${state} ${base} ${oid}"
STUB
chmod +x "${work}/bin/gh"
export PATH="${work}/bin:${PATH}"
export STUB_PRS="${work}/prs"
export GIT_CONFIG_GLOBAL="${work}/gitconfig"
export GIT_CONFIG_NOSYSTEM=1
printf '[user]\n\tname = test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[advice]\n\tdetachedHead = false\n' > "$GIT_CONFIG_GLOBAL"

expect() {
  local name=$1 expected=$2 actual=$3
  if [[ "$actual" == "$expected" ]]; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name}: got [${actual}], expected [${expected}]"
    failures=$((failures + 1))
  fi
}

put() {
  mkdir -p "$(dirname "$1")"
  printf '%s' "$2" > "$1"
  git add -- "$1"
}

commit() {
  git commit --quiet --allow-empty -m "$1"
  git rev-parse HEAD
}

new_repo() {
  repo="${work}/$1"
  rm -rf "$repo"
  git init --quiet "$repo"
  cd "$repo"
  : > "$STUB_PRS"
}

start_merge() {
  git switch --quiet fork
  git -c merge.conflictStyle=diff3 merge --no-commit --no-ff upstream > /dev/null 2>&1 || true
  report="${repo}/../$(basename "$repo").tsv"
  rm -f "$report"
}

run_rules() {
  "$helper" apply "$report" "$@" > /dev/null
}

decision() {
  awk -F '\t' -v p="$1" '$2 == p { print $1 " " $3; exit }' "$report"
}

reason() {
  awk -F '\t' -v p="$1" '$2 == p { print $4; exit }' "$report"
}

unmerged() {
  git diff --name-only --diff-filter=U | tr '\n' ' ' | sed 's/ $//'
}

tasks() {
  awk -F '\t' '$1 == "regenerate" { print $2 }' "$report" | sort | tr '\n' ' ' | sed 's/ $//'
}

staged_is_theirs() {
  if [[ "$(git rev-parse ":0:$1")" == "$(git rev-parse "upstream:$1")" ]]; then echo yes; else echo no; fi
}

echo '# generated files'
new_repo generated
put open-api/immich-openapi-specs.json $'{\n  "paths": {}\n}\n'
put packages/sdk/src/fetch-client.ts $'export const a = 1;\n'
put server/src/queries/album.repository.sql $'select 1\n'
put pnpm-lock.yaml $'lockfileVersion: 9\npackages: {}\n'
put package.json $'{"name": "root"}\n'
put mise.toml $'[tools]\nnode = "26"\n'
put mise.lock $'node 26.0.0\n'
put mobile/mise.lock $'flutter 3\n'
put mobile/ios/Podfile.lock $'PODS: []\n'
put mobile/pubspec.yaml $'name: immich\n'
put server/src/other.ts $'base\n'
commit base > /dev/null
git branch -q upstream
git switch --quiet -c fork
put open-api/immich-openapi-specs.json $'{\n  "paths": {"/move": {}}\n}\n'
put packages/sdk/src/fetch-client.ts $'export const a = 1;\nexport function moveAssetsToAlbum() {}\n'
put server/src/queries/album.repository.sql $'select 1\n-- moveAssetIds\n'
put pnpm-lock.yaml $'lockfileVersion: 9\npackages: {fork: 1}\n'
put mise.lock $'node 26.0.1\n'
put mobile/mise.lock $'flutter 3.1\n'
put mobile/ios/Podfile.lock $'PODS: [fork]\n'
put mobile/pubspec.yaml $'name: immich\ndependencies: fork\n'
put server/src/other.ts $'fork\n'
commit fork > /dev/null
git switch --quiet upstream
put open-api/immich-openapi-specs.json $'{\n  "paths": {"/new": {}}\n}\n'
put packages/sdk/src/fetch-client.ts $'export const a = 2;\n'
put server/src/queries/album.repository.sql $'select 2\n'
put pnpm-lock.yaml $'lockfileVersion: 9\npackages: {upstream: 1}\n'
put mise.toml $'[tools]\nnode = "27"\n'
put mise.lock $'node 27.0.0\n'
git rm --quiet mobile/mise.lock
put mobile/ios/Podfile.lock $'PODS: [upstream]\n'
put server/src/other.ts $'upstream\n'
commit upstream > /dev/null

start_merge
run_rules
expect 'spec takes upstream and asks for open-api' 'resolved generated yes' "$(decision open-api/immich-openapi-specs.json) $(staged_is_theirs open-api/immich-openapi-specs.json)"
expect 'sdk takes upstream' 'resolved generated yes' "$(decision packages/sdk/src/fetch-client.ts) $(staged_is_theirs packages/sdk/src/fetch-client.ts)"
expect 'sql takes upstream' 'resolved generated yes' "$(decision server/src/queries/album.repository.sql) $(staged_is_theirs server/src/queries/album.repository.sql)"
expect 'pnpm lock with identical manifests takes upstream' 'resolved generated yes' "$(decision pnpm-lock.yaml) $(staged_is_theirs pnpm-lock.yaml)"
expect 'mise.lock with mise.toml from upstream takes upstream' 'resolved generated yes' "$(decision mise.lock) $(staged_is_theirs mise.lock)"
expect 'mobile/mise.lock deleted upstream is deleted' 'resolved generated absent' "$(decision mobile/mise.lock) $([[ -e mobile/mise.lock || -n "$(git ls-files -- mobile/mise.lock)" ]] && echo present || echo absent)"
expect 'Podfile.lock refused when pubspec.yaml differs' 'refused generated' "$(decision mobile/ios/Podfile.lock)"
expect 'refusal names the input' 'its input mobile/pubspec.yaml differs from upstream'"'"'s' "$(reason mobile/ios/Podfile.lock)"
expect 'unrelated file is left alone without a report line' '' "$(decision server/src/other.ts)"
expect 'still unmerged' 'mobile/ios/Podfile.lock server/src/other.ts' "$(unmerged)"
expect 'regeneration tasks, each once, none for a lock with identical inputs' 'open-api sql' "$(tasks)"
git merge --abort

start_merge
run_rules --no-regenerate
expect 'without regeneration the spec is refused' 'refused generated' "$(decision open-api/immich-openapi-specs.json)"
expect 'without regeneration sql is refused' 'refused generated' "$(decision server/src/queries/album.repository.sql)"
expect 'without regeneration a lock with identical inputs is still taken' 'resolved generated' "$(decision pnpm-lock.yaml)"
expect 'without regeneration no task is asked for' '' "$(tasks)"
git merge --abort

git switch --quiet fork
put package.json $'{"name": "root", "dependencies": {"fork": "1"}}\n'
commit 'fork dependency' > /dev/null
start_merge
run_rules
expect 'pnpm lock with a fork manifest change is taken and regenerated' 'resolved generated pnpm-lock' "$(decision pnpm-lock.yaml) $(tasks | tr ' ' '\n' | grep -x pnpm-lock)"
git merge --abort
start_merge
run_rules --no-regenerate
expect 'without regeneration that lock is refused' 'refused generated' "$(decision pnpm-lock.yaml)"
git merge --abort

echo '# regeneration for conflicted sources'
new_repo sources
put server/src/controllers/album.controller.ts $'base\n'
put server/src/repositories/album.repository.ts $'base\n'
put server/src/services/album.service.spec.ts $'base\n'
put web/src/lib/a.ts $'base\n'
commit base > /dev/null
git branch -q upstream
git switch --quiet -c fork
for file in server/src/controllers/album.controller.ts server/src/repositories/album.repository.ts server/src/services/album.service.spec.ts web/src/lib/a.ts; do put "$file" $'fork\n'; done
commit fork > /dev/null
git switch --quiet upstream
for file in server/src/controllers/album.controller.ts server/src/repositories/album.repository.ts server/src/services/album.service.spec.ts web/src/lib/a.ts; do put "$file" $'upstream\n'; done
commit upstream > /dev/null
start_merge
run_rules
expect 'a conflicted controller and repository ask for open-api and sql' 'open-api sql' "$(tasks)"
expect 'the source files stay for the next layers' 'server/src/controllers/album.controller.ts server/src/repositories/album.repository.ts server/src/services/album.service.spec.ts web/src/lib/a.ts' "$(unmerged)"
git merge --abort
start_merge
run_rules --no-regenerate
expect 'without regeneration conflicted sources ask for nothing' '' "$(tasks)"
git merge --abort
new_repo sources-other
put server/src/services/album.service.spec.ts $'base\n'
put web/src/lib/a.ts $'base\n'
commit base > /dev/null
git branch -q upstream
git switch --quiet -c fork
for file in server/src/services/album.service.spec.ts web/src/lib/a.ts; do put "$file" $'fork\n'; done
commit fork > /dev/null
git switch --quiet upstream
for file in server/src/services/album.service.spec.ts web/src/lib/a.ts; do put "$file" $'upstream\n'; done
commit upstream > /dev/null
start_merge
run_rules
expect 'a conflicted spec file or web file asks for nothing' '' "$(tasks)"
git merge --abort

echo '# locale files'
new_repo locale
en_base=$'{\n  "album": "Album",\n  "errors": {\n    "a": "A"\n  },\n  "hello": "Hello",\n  "removed_upstream": "Old"\n}\n'
put i18n/en.json "$en_base"
put i18n/de.json $'{\n  "album": "Album",\n  "assets_count": "{count, plural, one {# Datei} other {# Dateien}}",\n  "hello": "Hallo"\n}\n'
put i18n/ar.json $'{\n  "album": "ألبوم",\n  "assets_count": "{count, plural, zero {لا ملفات} one {ملف} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}",\n  "hello": "مرحبا"\n}\n'
put i18n/fr.json $'{\n  "hello": "Bonjour"\n}\n'
commit base > /dev/null
git branch -q upstream
git switch --quiet -c fork
put i18n/en.json $'{\n  "album": "Album",\n  "errors": {\n    "a": "A",\n    "cannot_move": "Could not move"\n  },\n  "hello": "Hello",\n  "move_to_album": "Move to album",\n  "removed_upstream": "Old"\n}\n'
put i18n/de.json $'{\n  "album": "Album",\n  "assets_count": "{count, plural, one {# Datei} other {# Dateien}}",\n  "assets_moved_to_album_count": "{count, plural, one {# Datei verschoben} other {# Dateien verschoben}}",\n  "hello": "Hallo",\n  "move_to_album": "In Album verschieben"\n}\n'
put i18n/ar.json $'{\n  "album": "ألبوم",\n  "assets_count": "{count, plural, zero {لا ملفات} one {ملف} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}",\n  "assets_moved_to_album_count": "{count, plural, zero {لم يُنقل شيء} one {نُقل ملف} two {نُقل ملفان} few {نُقلت # ملفات} many {نُقل # ملفًا} other {نُقل # ملف}}",\n  "hello": "مرحبا",\n  "move_to_album": "نقل إلى ألبوم"\n}\n'
put i18n/fr.json $'{\n  "hello": "Salut"\n}\n'
commit fork > /dev/null
git switch --quiet upstream
put i18n/en.json $'{\n  "album": "Albums",\n  "errors": {\n    "a": "A",\n    "b": "B"\n  },\n  "hello": "Hello",\n  "zebra": "Zebra"\n}\n'
put i18n/de.json $'{\n  "album": "Fotoalbum",\n  "assets_count": "{count, plural, one {# Element} other {# Elemente}}",\n  "hello": "Hallo",\n  "new_upstream": "Neu"\n}\n'
put i18n/ar.json $'{\n  "album": "ألبوم الصور",\n  "assets_count": "{count, plural, zero {لا عناصر} one {عنصر} two {عنصران} few {# عناصر} many {# عنصرًا} other {# عنصر}}",\n  "hello": "مرحبا"\n}\n'
put i18n/fr.json $'{\n  "hello": "Coucou"\n}\n'
commit upstream > /dev/null

start_merge
run_rules
expect 'en.json resolved by the locale rule' 'resolved locale' "$(decision i18n/en.json)"
expect 'en.json merges both sides and drops the key upstream deleted' '{"album":"Albums","errors":{"a":"A","b":"B","cannot_move":"Could not move"},"hello":"Hello","move_to_album":"Move to album","zebra":"Zebra"}' "$(jq -c . i18n/en.json)"
expect 'en.json written sorted with two spaces' "$(jq -S --indent 2 . i18n/en.json)" "$(cat i18n/en.json)"
expect 'de.json keeps the fork keys and the rewritten plural' '{"album":"Fotoalbum","assets_count":"{count, plural, one {# Element} other {# Elemente}}","assets_moved_to_album_count":"{count, plural, one {# Datei verschoben} other {# Dateien verschoben}}","hello":"Hallo","move_to_album":"In Album verschieben","new_upstream":"Neu"}' "$(jq -c . i18n/de.json)"
expect 'ar.json keeps all six plural categories of both sides' 'zero one two few many other|zero one two few many other' "$(jq -r '[.assets_count, .assets_moved_to_album_count] | map([scan("(zero|one|two|few|many|other) [{]") | .[0]] | join(" ")) | join("|")' i18n/ar.json)"
expect 'ar.json takes the rewritten neighbour' 'ألبوم الصور' "$(jq -r .album i18n/ar.json)"
expect 'fr.json with one key changed on both sides is refused' 'refused locale' "$(decision i18n/fr.json)"
expect 'the refusal names the key' 'key hello differs on both sides' "$(reason i18n/fr.json)"
expect 'only fr.json stays unmerged' 'i18n/fr.json' "$(unmerged)"
expect 'format task asked for once' 'i18n-format' "$(tasks)"
git merge --abort

git switch --quiet fork
put i18n/en.json $'{\n  "album": "Album",\n  "errors": "flat now",\n  "hello": "Hello",\n  "removed_upstream": "Old"\n}\n'
commit 'fork flattens errors' > /dev/null
start_merge
run_rules
expect 'an object on one side and a string on the other is refused' 'refused locale' "$(decision i18n/en.json)"
git merge --abort

echo '# locale deletions and additions'
new_repo locale-keys
put i18n/ja.json $'{\n  "both_add_diff_neighbour": "N",\n  "errors": {\n    "fork_deletes_nested": "FN",\n    "upstream_deletes_nested": "UN"\n  },\n  "fork_deletes": "F",\n  "keep": "K",\n  "upstream_deletes": "U",\n  "zz": "Z"\n}\n'
put i18n/ko.json $'{\n  "keep": "K"\n}\n'
put i18n/it.json $'{\n  "keep": "K",\n  "translated": "Old"\n}\n'
commit base > /dev/null
git branch -q upstream
git switch --quiet -c fork
put i18n/ja.json $'{\n  "both_add_diff_neighbour": "N",\n  "both_add_same": "S",\n  "errors": {\n    "upstream_deletes_nested": "UN"\n  },\n  "fork_adds": "A",\n  "keep": "K",\n  "upstream_deletes": "U",\n  "zz": "Z fork"\n}\n'
put i18n/ko.json $'{\n  "both_add": "fork",\n  "keep": "K"\n}\n'
put i18n/it.json $'{\n  "keep": "K fork"\n}\n'
commit fork > /dev/null
git switch --quiet upstream
put i18n/ja.json $'{\n  "both_add_diff_neighbour": "N upstream",\n  "both_add_same": "S",\n  "errors": {\n    "fork_deletes_nested": "FN"\n  },\n  "fork_deletes": "F",\n  "keep": "K",\n  "upstream_adds": "UA",\n  "zz": "Z"\n}\n'
put i18n/ko.json $'{\n  "both_add": "upstream",\n  "keep": "K"\n}\n'
put i18n/it.json $'{\n  "keep": "K",\n  "translated": "New"\n}\n'
commit upstream > /dev/null
start_merge
run_rules
expect 'ja.json resolved by the locale rule' 'resolved locale' "$(decision i18n/ja.json)"
expect 'ja.json drops the keys upstream deleted and the fork did not touch' 'null null' "$(jq -c '[.upstream_deletes, .errors.upstream_deletes_nested] | map(tostring) | join(" ")' -r i18n/ja.json)"
expect 'ja.json keeps the keys the fork deleted deleted' 'null null' "$(jq -c '[.fork_deletes, .errors.fork_deletes_nested] | map(tostring) | join(" ")' -r i18n/ja.json)"
expect 'ja.json keeps the key the fork added' 'A' "$(jq -r .fork_adds i18n/ja.json)"
expect 'ja.json keeps the key upstream added' 'UA' "$(jq -r .upstream_adds i18n/ja.json)"
expect 'ja.json keeps a key both sides added with the same value' 'S' "$(jq -r .both_add_same i18n/ja.json)"
expect 'ja.json takes each one-sided change' 'N upstream|Z fork|K' "$(jq -r '[.both_add_diff_neighbour, .zz, .keep] | join("|")' i18n/ja.json)"
expect 'ja.json result' '{"both_add_diff_neighbour":"N upstream","both_add_same":"S","errors":{},"fork_adds":"A","keep":"K","upstream_adds":"UA","zz":"Z fork"}' "$(jq -c . i18n/ja.json)"
expect 'ko.json with a key both sides added differently is refused' 'refused locale' "$(decision i18n/ko.json)"
expect 'the ko.json refusal names the key' 'key both_add differs on both sides' "$(reason i18n/ko.json)"
expect 'it.json with a key upstream changed and the fork deleted is refused' 'refused locale' "$(decision i18n/it.json)"
expect 'the it.json refusal names the key' 'key translated differs on both sides' "$(reason i18n/it.json)"
expect 'ko.json and it.json stay unmerged' 'i18n/it.json i18n/ko.json' "$(unmerged)"
git merge --abort

echo '# carried pull requests'
new_repo carried
put .github/fork/upstream-prs.md ''
put web/a.ts $'a base\n'
put web/b.ts $'b base\n'
put web/c.ts $'c base\n'
put web/d.ts $'d base\n'
base=$(commit base)
git branch -q upstream
git switch --quiet -c pr-merged
put web/a.ts $'a from pr 1\n'
put web/b.ts $'b from pr 1\n'
put web/d.ts $'d from pr 1\n'
pr1=$(commit 'pr 1')
git switch --quiet -c pr-open "$base"
put web/c.ts $'c from pr 2\n'
pr2=$(commit 'pr 2')
git switch --quiet -c fork "$base"
git merge --quiet --no-ff pr-merged -m 'merge: upstream PR 33190'
git merge --quiet --no-ff pr-open -m 'merge: upstream PR 33191'
put web/b.ts $'b from pr 1\nfork edit\n'
commit 'fork edits b' > /dev/null
put .github/fork/upstream-prs.md "$(printf '| PR | Title | Head SHA merged | Merged into fork |\n| --- | --- | --- | --- |\n| [#33190](https://github.com/immich-app/immich/pull/33190) | one | \x60%s\x60 | 2026-11-14 |\n| [#33191](https://github.com/immich-app/immich/pull/33191) | two | \x60%s\x60 | 2026-11-14 |\n' "$pr1" "$pr2")"
commit 'carry' > /dev/null
git switch --quiet upstream
put web/a.ts $'a squashed upstream\n'
put web/b.ts $'b squashed upstream\n'
put web/c.ts $'c upstream\n'
put web/d.ts $'d squashed upstream\n'
squash=$(commit 'upstream squash of pr 1')

echo "33190 MERGED main ${squash}" > "$STUB_PRS"
echo "33191 OPEN main -" >> "$STUB_PRS"
start_merge
run_rules
expect 'file only from a merged carried pr takes upstream' 'resolved carried yes' "$(decision web/a.ts) $(staged_is_theirs web/a.ts)"
expect 'file also changed by a fork commit is refused' 'refused carried' "$(decision web/b.ts)"
expect 'file from an open carried pr is refused' 'refused carried' "$(decision web/c.ts)"
expect 'the refusal says the pr is open' 'upstream PR 33191 is OPEN into main upstream' "$(reason web/c.ts)"
expect 'the resolution names the merged pr' "upstream's version, upstream PR 33190 merged upstream" "$(reason web/a.ts)"
expect 'row of the merged pr is dropped' 'drop-row 33190' "$(awk -F '\t' '$1 == "drop-row" { print $1 " " $2 }' "$report")"
expect 'the dropped rows line names the upstream pr' 'Carried pull request rows dropped: upstream PR 33190' "$("$helper" dropped "$report")"
expect 'no upstream number is written as #N in the report or the dropped rows line' '' "$({ cut -f 4- "$report"; "$helper" dropped "$report"; } | grep -E '(^|[^A-Za-z])#[0-9]{3,}' || true)"
expect 'table keeps only the open pr' '#33191' "$(git show :0:.github/fork/upstream-prs.md | sed -n -E 's/^\| \[(#[0-9]+)\].*/\1/p' | tr '\n' ' ' | sed 's/ $//')"
git merge --abort

echo "33190 MERGED main 0000000000000000000000000000000000000001" > "$STUB_PRS"
echo "33191 OPEN main -" >> "$STUB_PRS"
start_merge
run_rules
expect 'a merge commit outside the merged range is refused' 'refused carried' "$(decision web/a.ts)"
expect 'nothing is dropped then' '' "$(awk -F '\t' '$1 == "drop-row"' "$report")"
git merge --abort

echo "33190 MERGED main ${squash}" > "$STUB_PRS"
echo "33191 OPEN main -" >> "$STUB_PRS"
git switch --quiet fork
git switch --quiet -c evil "$base"
git merge --quiet --no-ff --no-commit pr-merged > /dev/null 2>&1 || true
printf 'd from pr 1\nhand edit in the merge\n' > web/d.ts
git add web/d.ts
git commit --quiet -m 'merge: upstream PR 33190 again with a hand edit'
git switch --quiet fork
git merge --quiet --no-ff evil -m 'merge evil' > /dev/null 2>&1 || { git checkout --quiet --theirs web/d.ts; git add web/d.ts; git commit --quiet -m 'merge evil'; }
start_merge
run_rules
expect 'a merge commit that changed the file by hand is refused' 'refused carried' "$(decision web/d.ts)"
git merge --abort

: > "$STUB_PRS"
start_merge
run_rules
expect 'an unreadable pr state is refused' 'refused carried' "$(decision web/a.ts)"
git merge --abort

echo '# upstream pull requests in generated text'
printf 'drop-row\t33190\ndrop-row\t33191\nresolved\tweb/a.ts\tcarried\tx\n' > "${work}/dropped.tsv"
expect 'several dropped rows are listed as upstream PR N' 'Carried pull request rows dropped: upstream PR 33190, upstream PR 33191' "$("$helper" dropped "${work}/dropped.tsv")"
: > "${work}/none.tsv"
expect 'no dropped rows print nothing' '' "$("$helper" dropped "${work}/none.tsv")"
fork_root="$(cd "$(dirname "$helper")/../.." && pwd)"
fork_pull_request_variables='PULL_REQUEST|RESOLUTION_PULL_REQUEST|OFFER_PULL_REQUEST|pull_request|open_pull_request|closed_pull_request|closed|rejected_number'
generators=("${fork_root}"/.github/workflows/fork-*.yml)
for file in "${fork_root}"/.github/fork/*.sh "${fork_root}"/.github/fork/*.py; do
  [[ "$(basename "$file")" == test-* ]] || generators+=("$file")
done
expect 'generated text writes # only before fork pull request numbers' '' "$(grep -n -o -E '#\$\{?[A-Za-z_]+|#%[sd]|s/\^/#/' "${generators[@]}" | grep -v -E "#\\$\\{?(${fork_pull_request_variables})$" | grep -v -E '/resolve-conflicts\.sh:[0-9]+:#\$\{number$' || true)"
carried_table_parser="\"^\\| \\[#\${number}\\]\\("
expect 'the only upstream number after # left is the carried table parser' '1' "$(grep -c -F "$carried_table_parser" "${fork_root}/.github/fork/resolve-conflicts.sh")"

echo '# conflict markers'
new_repo markers
put notes.md $'Title\n=======\n'
put code.ts $'x\n'
commit base > /dev/null
printf 'Title\n=======\n' > notes.md
expect 'a setext heading both sides have is not a marker' '0' "$("$helper" markers HEAD HEAD notes.md > /dev/null && echo 0 || echo 1)"
printf 'Title\n=======\nmore\n=======\n' > notes.md
expect 'an extra separator line is a marker' 'notes.md' "$("$helper" markers HEAD HEAD notes.md || true)"
printf '<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> upstream\n' > code.ts
expect 'classic markers are found' 'code.ts' "$("$helper" markers HEAD HEAD code.ts || true)"
printf 'x\n||||||| base\n' > code.ts
expect 'a diff3 base marker is found' 'code.ts' "$("$helper" markers HEAD HEAD code.ts || true)"
printf 'x <<<<<<< not at line start\n' > code.ts
expect 'marker text inside a line is not a marker' '0' "$("$helper" markers HEAD HEAD code.ts > /dev/null && echo 0 || echo 1)"

if ((failures > 0)); then
  echo "${failures} check(s) failed"
  exit 1
fi
echo "All checks passed"

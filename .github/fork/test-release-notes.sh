#!/usr/bin/env bash

set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/release-notes.sh"
failures=0

pass() { echo "ok   $*"; }
flunk() {
  echo "FAIL $*"
  failures=$((failures + 1))
}

expected_support=$(
  cat << 'EOF'
## Support

- Support this fork's work: [Buy Me a Coffee](https://buymeacoffee.com/pcileky2q) takes a card and needs no account; [GitHub Sponsors](https://github.com/sponsors/allamiro) offers monthly tiers and needs a GitHub login. Both pay the fork's maintainer, not the Immich team, and do not buy an Immich supporter key.
- Support Immich itself: [buy a supporter key from the Immich team](https://buy.immich.app/).
EOF
)

write_notes() {
  env \
    TAG=v3.4.1-fork.2 \
    BASE=v3.4.1 \
    UPSTREAM_BASE_COMMIT=0123456789abcdef0123456789abcdef01234567 \
    SOURCE_COMMIT=89abcdef0123456789abcdef0123456789abcdef \
    REPOSITORY=allamiro/immich \
    IMAGE=ghcr.io/allamiro/allamiro-photos-server \
    DIGEST="sha256:$(printf '0123456789abcdef%.0s' 1 2 3 4)" \
    PLATFORMS='linux/amd64 linux/arm64' \
    DOCS_URL=https://github.com/allamiro/immich/blob/v3.4.1-fork.2/FORK.md \
    "$@" \
    "$script"
}

check_notes() {
  local name=$1
  shift
  local notes
  if ! notes=$(write_notes "$@" 2>&1); then
    flunk "${name}: exited with an error: ${notes}"
    return
  fi

  local support_lines
  support_lines=$(wc -l <<< "$expected_support")
  if [[ "$(tail -n "$support_lines" <<< "$notes")" == "$expected_support" ]]; then
    pass "${name}: ends with the support block"
  else
    flunk "${name}: does not end with the support block"
  fi

  if [[ $(grep -c '^## Support$' <<< "$notes") -eq 1 ]]; then
    pass "${name}: one support heading"
  else
    flunk "${name}: support heading missing or repeated"
  fi

  local heading
  for heading in '## Base' '## Source' '## Container image' '## Database' '## License and warranty'; do
    if grep -qx -- "$heading" <<< "$notes"; then
      pass "${name}: keeps ${heading}"
    else
      flunk "${name}: lost ${heading}"
    fi
  done

  if [[ "$(head -n 1 <<< "$notes")" == '**Unofficial fork build.**'* ]]; then
    pass "${name}: starts with the unofficial notice"
  else
    flunk "${name}: does not start with the unofficial notice"
  fi

  if grep -qF 'Allamiro Photos is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team' <<< "$notes"; then
    pass "${name}: names Allamiro Photos as an unofficial fork of Immich"
  else
    flunk "${name}: lacks the Allamiro Photos notice"
  fi

  if grep -qi 'Immich Allamiro' <<< "$notes"; then
    flunk "${name}: uses the retired name Immich Allamiro"
  else
    pass "${name}: does not use the retired name"
  fi

  if grep -qF 'docker pull ghcr.io/allamiro/allamiro-photos-server:v3.4.1-fork.2' <<< "$notes"; then
    pass "${name}: pulls the new image name"
  else
    flunk "${name}: does not pull the new image name"
  fi

  local argument legacy_image='' legacy_until='' migrations=''
  for argument in "$@"; do
    case "$argument" in
      LEGACY_IMAGE=*) legacy_image=${argument#LEGACY_IMAGE=} ;;
      MIGRATION_CHANGES=*) migrations=${argument#MIGRATION_CHANGES=} ;;
      LEGACY_UNTIL=*) legacy_until=${argument#LEGACY_UNTIL=} ;;
    esac
  done

  local database
  database=$(sed -n '/^## Database$/,/^## /p' <<< "$notes")
  if [[ -z "$migrations" ]]; then
    if grep -qF 'uses the same database schema as upstream v3.4.1, because the fork adds no database migration' <<< "$database"; then
      pass "${name}: says the schema is upstream's"
    else
      flunk "${name}: does not say the schema is upstream's"
    fi
  elif [[ "$migrations" == unknown ]]; then
    if grep -qF 'compared with upstream v3.4.1 could not be checked' <<< "$database" && ! grep -q 'same database schema' <<< "$database"; then
      pass "${name}: says the migrations could not be checked"
    else
      flunk "${name}: does not say the migrations could not be checked"
    fi
  else
    local listed expected_list
    listed=$(sed -nE "s/^- \`(.*)\`\$/\\1/p" <<< "$database")
    expected_list=$(grep . <<< "$migrations")
    if [[ "$listed" == "$expected_list" ]] && grep -qF 'This build changes database migrations compared with upstream v3.4.1:' <<< "$database" \
      && ! grep -q 'same database schema' <<< "$database"; then
      pass "${name}: lists exactly the changed migrations"
    else
      flunk "${name}: lists '${listed//$'\n'/ }', expected '${expected_list//$'\n'/ }'"
    fi
  fi

  local legacy_line="- The same image is also published under its old name \`${legacy_image}:v3.4.1-fork.2\` until ${legacy_until}. After that date the old name receives no updates; switch to \`ghcr.io/allamiro/allamiro-photos-server\`."
  local legacy_count expected_count=0
  [[ -z "$legacy_image" ]] || expected_count=1
  legacy_count=$(grep -cxF -- "$legacy_line" <<< "$notes" || true)
  if [[ "$legacy_count" -eq "$expected_count" ]] && { [[ "$expected_count" -eq 1 ]] || [[ "$notes" != *immich-server-allamiro* ]]; }; then
    pass "${name}: old image name line count ${legacy_count}"
  else
    flunk "${name}: old image name line count ${legacy_count}, expected ${expected_count}"
  fi
}

check_notes 'first release, no migrations' PREVIOUS_TAG= MIGRATION_CHANGES=
check_notes 'release while the old name is published' PREVIOUS_TAG=v3.4.1-fork.1 MIGRATION_CHANGES= \
  LEGACY_IMAGE=ghcr.io/allamiro/immich-server-allamiro LEGACY_UNTIL=2027-06-09
check_notes 'later release, migrations unknown' PREVIOUS_TAG=v3.4.1-fork.1 MIGRATION_CHANGES=unknown
check_notes 'changed migrations' PREVIOUS_TAG=v3.4.1-fork.1 \
  MIGRATION_CHANGES=$'server/src/schema/migrations/1-a.ts\nserver/src/schema/migrations/2-b.ts'

if [[ $failures -gt 0 ]]; then
  echo "${failures} check(s) failed"
  exit 1
fi
echo "all checks passed"

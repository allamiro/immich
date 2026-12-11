# About Allamiro Photos

Allamiro Photos is an unofficial, personal fork of Immich ([immich-app/immich](https://github.com/immich-app/immich)). It is not affiliated with or endorsed by FUTO or the Immich team, and they do not support it. For the official project, use the upstream repository and its documentation.

## Name

IMMICH is a trademark of FUTO, and the code license (AGPL-3.0) grants no trademark rights. This fork therefore has its own name, Allamiro Photos, and the fork's own pages (the front page `.github/README.md`, this file, the release notes and the download statistics page) do not use Immich's logo. The fork has its own logo, a fan of three photo prints, shown on the front page and the download statistics page. Upstream's `README.md` in the repository root is upstream's file and keeps Immich's logo. The fork uses the word Immich only to say what it is based on: "Allamiro Photos is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team." The repository keeps its name `allamiro/immich`, and the mobile apps keep their identifiers, because changing those would break links and force a reinstall. The web app inside the image is still upstream's interface and shows upstream's name and logo in some places. Mobile builds of `main` keep upstream's name, identifiers and icon. Fork releases up to v3.4.2-fork.1 have a launcher icon derived from upstream's logo; `FORK.md` on `fork/v3.4` describes the icon of the stable line's current builds.

The fork is published under the same license as upstream, the GNU Affero General Public License v3 (see [LICENSE](LICENSE)). All upstream copyright notices are unchanged. The source for every published image or app build is this repository, at the commit named in the image tag.

There is no warranty and no support. Use it at your own risk, and back up your data first.

## What is different from upstream

Changes begin on 14 November 2026.

- **Move to album.** Select assets in an album and move them to another existing or new album in one step. The server adds the assets to the target album and removes them from the source album in a single database transaction, so a failed request moves nothing. The endpoint is `PUT /albums/{id}/assets/move`. It is available in the web app and the mobile app. The feature adds no database migration.
- **Fork automation** in `.github/workflows/fork-*.yml`: image builds, a scheduled merge of upstream, and regression and mutation tests that check Move to album after every merge.
- **Carried upstream pull requests** that are approved but not yet merged upstream are listed in [.github/fork/upstream-prs.md](.github/fork/upstream-prs.md). Each is dropped once upstream merges it.

Everything else is upstream code. The fork merges upstream regularly; conflicts that the sync workflow cannot resolve are tracked as issues in this repository.

When some of the selected assets are already in the target album, the apps ask first: move all of them (the ones already there only leave this album), skip those, or cancel. When all of them are already there, the choice is to remove them from this album or keep them in both. The message after the move says what happened to each group. In the web app, adding assets to an album they are already in says so instead of reporting success, as the mobile app already did.

## Feature tests

Fork Sync Upstream calls two workflows after every merge of upstream, and both must be green before a release is tagged or a build starts. They also run on pull requests that touch the feature.

- **Fork Regression** (`fork-regression.yml`) runs, each as its own job: the OpenAPI clients (`mise //:open-api`, failing when the committed spec or SDK differ or the move operation is gone), the server (lint, type check, the album and album-move unit specs, and the medium specs against a real Postgres), the web app (type check, eslint on the feature files, the unit specs of the move query, the move flow, the duplicates dialog and the add-to-album duplicates toast, and the move Playwright spec against the production build with a mocked API), the mobile app (codegen, the Dart analyzer, every test that mentions the move, and the OpenAPI patch coverage test against upstream's spec of the branch's own line: upstream main, or upstream `release/vX.Y` for `fork/vX.Y`, resolved by `.github/fork/upstream-spec.sh`), and the album and album-move end-to-end specs against the Docker stack. Every test step also checks that at least the expected number of move tests ran, using the counts in the workflow's `env`, so deleting or skipping a test fails the job.
- **Fork Mutation Test** (`fork-mutation-test.yml`) runs Stryker on the move code of the web app and the server, and the fork's own runner `.github/mutation/dart/run.py` with the hand-written mutants in `.github/mutation/dart/mutants.json` on the mobile app, because Dart has no maintained mutation tool that parses the language. The web and server functions to mutate are listed in the workflow's target definitions; a function in a file other than the first `mutate` entry of the Stryker config is written as `<file>:<function>`. The Dart runner finds no mutants on its own, so new mobile move code needs new entries in `mutants.json`; it mutates a temporary copy of `mobile/lib`. The break thresholds are in `.github/mutation/stryker.*.config.json` and `mutants.json`.

## Translations

Upstream's strings are translated in upstream's Weblate project and reach the fork through its regular merge of upstream. Strings that exist only in this fork, such as the Move to album labels and messages, are not part of that Weblate project, so they are added to `i18n/en.json` and translated directly in this repository's other locale files: currently 75 of them, while the remaining locales show the English text. This is the fork's only exception to the rule in `AGENTS.md` that only `i18n/en.json` is edited by hand. These translations have not been reviewed by native speakers; if one reads wrong, please open an issue in this repository with the language, the string and a better wording.

## Upstream sync and conflict resolution

The workflow Fork Sync Upstream (`.github/workflows/fork-sync-upstream.yml`) merges upstream `main` into this fork. A merge without conflicts is pushed to the default branch in mode `merge` (the default), or to a `sync/upstream-<date>` branch with a pull request in mode `pr` (repository variable `UPSTREAM_SYNC_MODE` or the `mode` input of a manual run). A merge with conflicts goes through these layers, in this order:

1. **Rules** (`.github/fork/resolve-conflicts.sh apply`). Every conflicted path gets the first rule that matches it; a rule resolves the path only when all its conditions hold, otherwise the path stays for the next layer.
   - Generated files: `open-api/immich-openapi-specs.json` and `packages/sdk/src/fetch-client.ts` take upstream's version and are regenerated with `mise //:open-api`, `server/src/queries/*.sql` with `mise //:sql`, and `pnpm-lock.yaml` with `pnpm install --lockfile-only` when a manifest differs from upstream's. `mise.lock` and `mise.dev.lock` in any directory take upstream's version only when every mise configuration file (`mise.toml`, `mise.*.toml`, `.mise.toml`, `.miserc.toml`, in any directory) is identical to upstream's, and `mobile/ios/Podfile.lock` only when `mobile/ios/Podfile`, `mobile/pubspec.yaml` and `mobile/pubspec.lock` are; these lockfiles are never regenerated.
   - Server sources: a conflicted non-test TypeScript file under `server/src` or `server/package.json` also asks for `mise //:open-api`, and one under `server/src/repositories` or `server/src/schema` also asks for `mise //:sql`, so the generated files match however the source conflict is resolved.
   - Locale files `i18n/<name>.json`: a three-way merge per key against the merge base, nested objects included. A key changed or deleted on one side only takes that side, a key added on one side only is kept, and a key changed differently on both sides, or changed on one side and deleted on the other, leaves the file for the next layer. The result is written sorted, as `mise //:i18n:format-fix` writes it.
   - Carried pull requests: a path whose fork-side commits since the merge base all belong to rows of [.github/fork/upstream-prs.md](.github/fork/upstream-prs.md) that upstream has merged into `main`, inside the merged range, and that no merge commit changed by hand, takes upstream's version, and those rows are removed.
   - `.github/workflows` and `.github/fork` always keep the fork's version.
2. **Recorded resolutions**: `git rerere` with the resolutions stored in `.github/fork/rerere`. A resolution commit adds the assisted resolutions it contains, so they are reviewed in its pull request and replayed by later syncs.
3. **Assisted resolution**, only when the secret `ANTHROPIC_API_KEY` is set, and at most once a day for the same remaining files. The job runs the action pinned in the workflow in a job of its own, with read-only contents permission, no other secret and a read-only token, limited to reading and editing files, and is told to resolve only the listed files against [.github/fork/move-to-album-contract.md](.github/fork/move-to-album-contract.md). A fresh job checks the result before anything is pushed: no conflict marker may remain, only the files that were still conflicted may change, nothing in `.github/workflows` or `.github/fork` may change, and the merge may differ from both parents only in conflicted, automatically merged or generated files. A result that fails a check is discarded and the conflict issue says why. Without the secret this layer is skipped.

Then the regeneration the rules asked for runs in upstream's server container, and only the generated files may change. A merge that needed any resolution is never pushed to the default branch: it is committed as `chore: merge upstream main at <sha>` on `sync/resolved-<date>-<sha10>`, Fork Regression and Fork Mutation Test run on it, and every result is recorded as the commit status `fork-sync/resolution-gate` on the gated commit. Only a green gate opens a pull request labelled `upstream-sync-resolved`; a red gate keeps the branch, updates the conflict issue and ends the run red. While the branch or its pull request waits, later runs merge new upstream commits on top of it (or rebuild it when the default branch moved), gate it again whenever its head has no successful `fork-sync/resolution-gate` status (after a red gate, or after a fix pushed to the branch), and otherwise only report that it waits for review. A head whose generated files could not be regenerated is never gated: the runs report that the branch waits until the regenerated files are pushed on top of it, and a merge of newer upstream commits on top of that head runs the missing regeneration again. Closing such a pull request without merging it rejects that resolution: the same merge is not resolved automatically again, even under a new branch name, until upstream or the default branch moves.

Stable branches `fork/vX.Y` follow upstream's `release/vX.Y` with the rules and recorded resolutions only; a fully resolved merge is offered as a pull request into the line, and any conflict in `server/package.json` is left to the owner.

Other commands of the resolver: `resolve-conflicts.sh markers OURS THEIRS PATH...` exits 1 and names every path that still holds a conflict marker (a line of seven `=` counts only when the file has more of them than both sides), and `resolve-conflicts.sh unpack ARCHIVE SHA256 COMMIT DIRECTORY` checks the digest of the resolution passed between jobs and fetches its commit. The environment variables `UPSTREAM_REPOSITORY`, `UPSTREAM_BRANCH` and `CARRIED_PRS_FILE` override the defaults; the carried rule needs `gh` with a token. The tests are `bash .github/fork/test-resolve-conflicts.sh`, run with the other fork script tests by `mise run //.github:fork-test`.

Cost of the assisted layer: every run that reaches it is billed to the `ANTHROPIC_API_KEY` account. The model is the repository variable `SYNC_RESOLVER_MODEL` (default `claude-opus-5-5`, USD 4 per million input tokens and 20 per million output tokens; `claude-sonnet-5-5` costs half and resolves less reliably). A run over about ten conflicted files typically uses a few hundred thousand input tokens, mostly cached, and tens of thousands of output tokens, roughly one to five US dollars. `SYNC_RESOLVER_MAX_TURNS` (default 60) caps a run.

## Container image

```
ghcr.io/allamiro/allamiro-photos-server
```

The image used to be called `ghcr.io/allamiro/immich-server-allamiro`. Until 9 June 2027 every build is published under both names with the same digest and tags, and the same run attests both. After that date the old name receives no updates: its tags stay where they are, so switch to the new name before then. The build stops publishing the old name by itself after that date.

Releases made before the rename, starting with `v3.4.2-fork.1`, were copied to the new name without rebuilding, so they have the same digest under both names. Their image labels keep the old title, because changing a label would change the digest. A dispatch of Fork Build Image with the input `copy-release` set to a release tag makes such a copy: it copies the release tag, its commit tag and, if the old name's `latest` is that release, `latest`, never moves an existing tag to another image, checks the copy with `.github/fork/verify-image.sh` like a build, and attests it. The only check it relaxes is the title: a copy of a release built before the rename may keep exactly the old title label, and no other label may use the old name.

The image contains the server and the bundled web app. The machine-learning container is the unmodified upstream image.

| Tag | Meaning |
| --- | --- |
| `vX.Y.Z-fork.N` | A build of upstream release `vX.Y.Z` plus this fork's changes. The server reports version `X.Y.Z-fork.N`. |
| `latest` | The newest `vX.Y.Z-fork.N` build. Release candidates such as `vX.Y.Z-rc.1-fork.N` never become `latest`. |
| `edge`, `main` | The newest build of this fork's default branch, which follows upstream development. Its version label can be ahead of or behind the latest release, and it can carry database migrations that the latest release does not. |
| `<short commit>` | The exact commit the image was built from. |
| other names | Test builds of other branches, for example `fork-identity`. Do not use them. |

No image of this fork is ever tagged with an upstream release name such as `v3.4.1`, and a published `vX.Y.Z-fork.N` tag is never moved to another commit. `latest`, `edge` and `main` move only after the new image passed the build's checks.

Every image names this repository as its source. The About dialog and `/api/server/about` link to this repository, to the workflow run that built the image and to the commit; the build rewrites those lines of `server/Dockerfile` with `.github/fork/rebrand-dockerfile.sh` before building. The image labels say the same: `org.opencontainers.image.title` is "Allamiro Photos (unofficial fork of Immich)" (copies of releases built before the rename keep their old title, see above), `io.github.allamiro.fork.unofficial` is `true`, `io.github.allamiro.fork.base` names the upstream release (or the upstream `main` commit) the build is based on, and `org.opencontainers.image.revision` is the commit.

A `vX.Y.Z-fork.N` build uses the same database schema as upstream release `vX.Y.Z`, because the fork adds no migration. An `edge` build follows upstream development, whose migrations only move forward. Use a separate test instance or back up your database before trying it.

To use it, put a fork release tag on the server image in the upstream `docker-compose.yml`, and in `.env` set `IMMICH_VERSION` to the upstream release it is based on (`vX.Y.Z` for `vX.Y.Z-fork.N`), so that the machine-learning container runs the same version. Leave everything else as it is:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:vX.Y.Z-fork.N
```

## Releases

Each `vX.Y.Z-fork.N` tag has a GitHub release in this repository: <https://github.com/allamiro/immich/releases>. Its notes are written by the build from facts: the upstream release it is based on, the fork commit and its changes, the image digest and platforms. Upstream's release notes describe upstream's changes only. Android APKs are attached to the same release only when they are signed with this repository's release keystore.

## Download statistics

The workflow Fork Download Stats (`.github/workflows/fork-download-stats.yml`) publishes how often the image was downloaded, on GitHub Pages: <https://allamiro.github.io/immich/stats/> with its data in `stats/history.json`, and shields.io endpoint badges in `badges/` (`downloads.json`, `releases-downloads.json`, `latest-release.json`, `upstream-base.json`).

- GHCR has no pull log and the REST API has no download counts. `.github/fork/download-stats.py` reads the packages' public pages instead: the all-time total of each package page, and "Total downloads" and "Last week" of the page of every tagged version.
- It reads both image names, `allamiro-photos-server` and `immich-server-allamiro` (repository variable `STATS_PACKAGES`, comma separated; this is the default). Each name has its own counter and a pull counts only under the name it used, so the badges and the totals on the page are the sums of both names, and the page also lists each name on its own. The history of the old name continues: a history written before the rename is converted on the next run without losing a reading. A name that is not published or not public yet is listed as a note, not an error, until it can be read.
- The workflow runs every 6 hours, by hand, and when an image build is requested and three minutes after it finishes, so that the build's own pulls fall into short readings of their own.
- The history lives only on the published site. On the first run, when neither a history nor badges are published, tracking starts with that reading. Later runs read `stats/history.json` back, add a reading and publish the result. If an existing history cannot be read, nothing is published and the live numbers stay as they are; a site with badges but no history is refused rather than tracked from zero again.
- Per version, the growth between two readings counts as the fork's own ("ours") when the interval overlaps one of the version's own windows, otherwise as external:
  - the publish window, from the version's creation for `STATS_WINDOW_HOURS` hours (default 3);
  - the window of every run of the workflows in `STATS_OWN_WORKFLOWS` (default `fork-build-image.yml`) that targets the version, from `STATS_RUN_LEAD_MINUTES` (default 5) after its latest attempt started to `STATS_RUN_SLACK_MINUTES` (default 10) after it ended. A run targets a version when the run's commit (7 characters), branch or tag, or for a dispatched build the ref in the run name "Fork Build Image of <ref>", is one of the tags the version held during the run. An image build also targets every version that held `latest`, `main` or `edge` when it started, because the build checks those tags.
- Pulls listed in `.github/fork/download-stats-own-pulls.json`, for example manual checks by the owner, are taken off the external count. Each entry is `{"version_id": "<package version id>", "count": <pulls>, "at": "<UTC time>", "note": "<what was done>"}` and counts in the reading interval that contains `at`, at most that interval's growth.
- Downloads from before the first reading are shown as "before tracking" and never split. An interval that only partly overlaps a window counts as ours, so external leans low; manual pulls that are not listed lean it high. The numbers are an estimate.
- A version counts as a release when it ever held a `vX.Y.Z-fork.N` tag, so a rebuild that moves the tag to a new image keeps the old image's downloads in the release badge.
- At most 100 versions are read per run: versions that hold a release or channel tag first, then the newest. The others keep their last counts, and the run lists them as a note.
- Workflow runs are listed from 31 days before the last successful listing, which covers GitHub's 30-day limit for re-running a workflow and any API outage in between.
- A page or API answer that cannot be read keeps its previous value, and counts never go down. The script exits 0 when everything was read, 2 when something was not (the badges turn grey), 3 when that happened in `STATS_FAILURE_THRESHOLD` runs in a row (default 2; the workflow then ends red), and 1 on a fatal error, when nothing is written or published.
- The `STATS_*` values above are repository variables. The tests, `mise //.github:fork-test`, run in Fork Script Tests on every pull request that changes `.github/fork`.

## Verifying an image

The build signs a provenance attestation for every published image. To check that an image was built by this repository's workflow:

```bash
gh attestation verify oci://ghcr.io/allamiro/allamiro-photos-server:<tag> -R allamiro/immich
```

To read its labels and build metadata:

```bash
docker buildx imagetools inspect ghcr.io/allamiro/allamiro-photos-server:<tag> --format '{{json .Image}}'
```

## Building it yourself

To build the image yourself from a checkout, run from the repository root:

```bash
docker build -f server/Dockerfile -t allamiro-photos-server .
```

Such a build keeps upstream's links in the About dialog. To point them at this repository, run `.github/fork/rebrand-dockerfile.sh server/Dockerfile allamiro/immich <run id> <commit> allamiro-photos-server` first and do not commit the changed `server/Dockerfile`.

## Mobile apps

Mobile builds of fork releases (the `vX.Y.Z-fork.N` tags and the release branch `fork/v3.4`) are named Allamiro Photos and have their own identifiers, so they install next to the official Immich app instead of replacing it. Builds of `main` keep upstream's name and identifiers.

Their identifiers:

| Platform | Release | Debug |
| --- | --- | --- |
| Android application id | `io.github.allamiro.immichfork` | `io.github.allamiro.immichfork.debug` |
| iOS bundle id | `io.github.allamiro.immichfork` | `io.github.allamiro.immichforkdev` |

There are no store builds. Every build is made locally or by this repository's workflow and signed with whatever key the builder has. Without a release keystore, a release APK is signed with the Android debug key, which is public; never distribute such an APK, and sign builds you share with your own keystore. The workflow attaches APKs to a GitHub release only when they are signed with the repository's release keystore. iOS builds are signed with your own Apple team.

Known overlaps with the official app when both are installed:

- Both apps register the `immich://` URL scheme and the `app.immich` scheme used for the OAuth login callback, because servers register `app.immich:///oauth-callback`. Android then asks which app should open the link; on iOS which app opens it is undefined.
- Universal links and passkeys for `my.immich.app` do not work with the fork's identifiers.
- A free Apple Personal Team may refuse the Associated Domains capability; remove it from your local signing setup if Xcode rejects it.

## Support

To support this fork's work, use [Buy Me a Coffee](https://buymeacoffee.com/pcileky2q), which takes a card and needs no account, or [GitHub Sponsors](https://github.com/sponsors/allamiro), which offers monthly tiers and needs a GitHub login. Both pay the fork's maintainer, not the Immich team, and do not buy an Immich supporter key. To support Immich itself, [buy a supporter key from the Immich team](https://buy.immich.app/). The purchase buttons in the fork's web app are upstream's and also go to the Immich team.

## Reporting problems

Open an issue in this repository: <https://github.com/allamiro/immich/issues>. Do not report problems with this fork to the upstream project.

# About Allamiro Photos

Allamiro Photos is an unofficial, personal fork of Immich ([immich-app/immich](https://github.com/immich-app/immich)). It is not affiliated with or endorsed by FUTO or the Immich team, and they do not support it. For the official project, use the upstream repository and its documentation.

## Name

IMMICH is a trademark of FUTO, and the code license (AGPL-3.0) grants no trademark rights. This fork therefore has its own name, Allamiro Photos, and the fork's own pages (the front page `.github/README.md`, this file, the release notes and the download statistics page) do not use Immich's logo. The fork has its own logo, a fan of three photo prints, shown on the front page and the download statistics page. Upstream's `README.md` in the repository root is upstream's file and keeps Immich's logo. The fork uses the word Immich only to say what it is based on: "Allamiro Photos is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team." The repository keeps its name `allamiro/immich`, and the mobile apps keep their identifiers, because changing those would break links and force a reinstall. The web app, the emails the server sends and the screens and widgets of the mobile app show the fork's logo, and page titles, emails, widgets and the interface texts in every language name the fork. FUTO Backups' own texts stay as upstream ships them, and Immich's purchase and supporter screens keep Immich's logo because they sell FUTO's product. The mobile apps built from `main` are named Allamiro Photos on the home screen and use the fork's logo as their launcher and notification icon. Fork releases up to v3.4.2-fork.1 have a launcher icon derived from upstream's logo; `FORK.md` on `fork/v3.4` describes the icon of the stable line's current builds.

The fork is published under the same license as upstream, the GNU Affero General Public License v3 (see [LICENSE](LICENSE)). All upstream copyright notices are unchanged. The source for every published image or app build is this repository, at the commit named in the image tag.

There is no warranty and no support. Use it at your own risk, and back up your data first.

## What is different from upstream

Changes begin on 14 November 2026.

- **Move to album.** Select assets in an album and move them to another existing or new album in one step. The server adds the assets to the target album and removes them from the source album in a single database transaction, so a failed request moves nothing. The endpoint is `PUT /albums/{id}/assets/move`. It is available in the web app and the mobile app. The feature adds no database migration.
- **Merge album.** On an album you own that is not shared, the album menu offers "Merge into another album": pick an existing or new album, confirm, and every asset moves there with the Move to album endpoint, in batches of 1000. The emptied album is then deleted with `DELETE /albums/{id}/if-empty`, which locks the album, checks that it holds no assets and deletes it in one transaction, and answers 409 when an asset is still there, for example one added during the merge; the assets stay in the library. If any asset could not be moved or the album is not empty, nothing is deleted and the message says why. It is in the web app only and adds no database migration.
- **Stack RAW and JPEG pairs.** An opt-in setting in the Stacks section of the user settings, off by default, stacks an uploaded RAW file with the JPEG or HEIC of the same photo, with the JPEG or HEIC as the primary asset. Only uploaded files take part: files of external libraries are never stacked, because external libraries are feature-frozen. A pair has the same owner, the same file name without extension (case-insensitive), the same camera make and model when both files record them, and local capture times at most 2 seconds apart, so a file with a time zone still pairs with one without. Photoshop (`.psd`) and Cineon (`.cin`) files are not treated as RAW. Nothing happens when another RAW or another JPEG or HEIC with the same name is within 2 seconds of either file of the pair, or when either file is already stacked, trashed, hidden or in the locked folder. Editing metadata, writing a sidecar or refreshing metadata later never stacks a pair again, so a pair you unstack stays unstacked. "Stack existing pairs" in the same section applies the rule once to the photos already uploaded (`POST /stacks/raw-jpeg`); it never changes an existing stack, but it does stack again pairs that were unstacked before. As with any upstream stack, moving the JPEG or HEIC (the primary) to the trash also hides the RAW from the timeline until the JPEG or HEIC is restored or the trash is emptied. The setting is kept in the user preferences, so the feature adds no database migration.
- **Fork automation** in `.github/workflows/fork-*.yml`: image builds, a scheduled merge of upstream, and regression and mutation tests that check Move to album after every merge.
- **Carried upstream pull requests** that are approved but not yet merged upstream are listed in [.github/fork/upstream-prs.md](.github/fork/upstream-prs.md). Each is dropped once upstream merges it.
- **Interrupted storage template moves are finished** (#32, `upstream issue 32305`). If the server stopped after a storage template move renamed a file but before the database got the new path, upstream never finishes the move and the asset keeps pointing at a file that no longer exists. The fork accepts the file at the recorded new path when the old one is gone: an original must match the asset's size, and its checksum when hash verification is on; a sidecar or a generated file has nothing to compare and is accepted as it is. Because the original's own file already occupies its template path, the original then gets the template path with a `+1` suffix, like any other name collision. A move whose file exists at neither path is left alone.

Everything else is upstream code. The fork merges upstream regularly, and conflicts are tracked as issues in this repository.

When some of the selected assets are already in the target album, the apps ask first: move all of them (the ones already there only leave this album), skip those, or cancel. When all of them are already there, the choice is to remove them from this album or keep them in both. The message after the move says what happened to each group. In the web app, adding assets to an album they are already in says so instead of reporting success, as the mobile app already did.

## Feature tests

Fork Sync Upstream calls two workflows after every merge of upstream, and both must be green before a release is tagged or a build starts. They also run on pull requests that touch the feature, without the OpenAPI clients job of Fork Regression: on a pull request the OpenAPI Clients job of the Test workflow checks the same generated files.

- **Fork Regression** (`fork-regression.yml`) runs, each as its own job: the OpenAPI clients (`mise //:open-api`, failing when the committed spec or SDK differ or the move operation is gone), the server (lint, type check, the album and album-move unit specs, and the medium specs against a real Postgres), the web app (type check, eslint on the feature files, the unit specs of the move query, the move flow, the duplicates dialog and the add-to-album duplicates toast, and the move Playwright spec against the production build with a mocked API), the mobile app (codegen, the Dart analyzer, every test that mentions the move, and the OpenAPI patch coverage test against upstream's spec of the branch's own line: upstream main, or upstream `release/vX.Y` for `fork/vX.Y`, resolved by `.github/fork/upstream-spec.sh`), and the album and album-move end-to-end specs against the Docker stack. Every test step also checks that at least the expected number of move tests ran, using the counts in the workflow's `env`, so deleting or skipping a test fails the job.
- **Fork Mutation Test** (`fork-mutation-test.yml`) runs Stryker on the move code of the web app and the server, and the fork's own runner `.github/mutation/dart/run.py` with the hand-written mutants in `.github/mutation/dart/mutants.json` on the mobile app, because Dart has no maintained mutation tool that parses the language. The web and server functions to mutate are listed in the workflow's target definitions; a function in a file other than the first `mutate` entry of the Stryker config is written as `<file>:<function>`. The Dart runner finds no mutants on its own, so new mobile move code needs new entries in `mutants.json`; it mutates a temporary copy of `mobile/lib`. The break thresholds are in `.github/mutation/stryker.*.config.json` and `mutants.json`.

## Translations

Upstream's strings are translated in upstream's Weblate project and reach the fork through its regular merge of upstream. Strings that exist only in this fork, such as the Move to album labels and messages, are not part of that Weblate project, so they are added to `i18n/en.json` and translated directly in this repository's other locale files: currently 73 of them have every such string, Khmer (`km`) and Mongolian (`mn`) have only the basic Move to album ones, and the remaining locales show the English text. This is the fork's only exception to the rule in `AGENTS.md` that only `i18n/en.json` is edited by hand. These translations have not been reviewed by native speakers; if one reads wrong, please open an issue in this repository with the language, the string and a better wording.

The strings in which the app names itself in everyday screens, such as "Welcome to Immich", the delete and empty-trash warnings and the mobile permission texts, say Allamiro Photos in every language. The fork does not edit upstream's values in `i18n/*.json` for this, because Weblate changes them all the time and every edit would conflict with the next merge of upstream. Instead the build derives the fork's wording from upstream's current text:

- `web/src/lib/fork/i18n-brand/overlay.json` lists the keys to rename (`keys`). For each of them, in every locale, the build takes upstream's current value and replaces the word Immich with Allamiro Photos where it stands on its own. When upstream rewords a string, the fork's wording follows on the next build.
- Where that replacement would be wrong or is not possible, the overlay holds the fork's full value for that locale and key (`overrides`), together with the upstream value it was written for. This is the case when the name is inflected ("v Immichi", "Immich'in", "Immichiin"), written in lower case, transliterated ("ইমিচ", "இம்மிச்") or glued to a word, and when a translation does not name the product at all; such a translation is stored unchanged. `suffixSeparators` lists the locales that attach a hyphen or apostrophe suffix to any name unchanged, so that "Immich-Server" becomes "Allamiro Photos-Server" there without an override.
- The web build applies the overlay with a Vite plugin (`web/src/lib/fork/i18n-brand/vite-plugin.ts`, registered in `web/vite.config.ts`), so the image build and `mise //web:dev` use it. The mobile translation codegen (`mise //mobile:translation`, part of `mise //mobile:codegen`) writes branded copies of the locale files to `mobile/.dart_tool/i18n-brand` and generates the Dart translations from them. The server does not use these strings.
- `node web/src/lib/fork/i18n-brand/cli.ts check i18n` checks the overlay against upstream's files. It fails when a key of the overlay is no longer in `i18n/en.json` (upstream deleted or renamed it), when upstream changed a value that has an override, when a value can neither be derived nor has an override, when an override does not name Allamiro Photos or still names Immich, and when a locale with overrides was deleted. It runs in `mise //.github:fork-test` and in Fork Regression, which gates every merge of upstream; the web build and the mobile codegen fail for the same reasons, so stale wording is never shipped. To fix a failure, update the override's `upstream` and `value`, remove an override that is no longer needed, or replace a renamed key in `keys`.

Many of upstream's strings have no translation yet in upstream's own locale files, and the apps show those in English. For 56 languages the fork fills these gaps from its own files, again without editing upstream's values in `i18n/*.json`. The fill texts are machine-made and not reviewed by native speakers, so expect mistakes, more in the languages that had many gaps (Icelandic, Telugu, Swiss German, Kannada, Albanian and Serbian have the most). Upstream's community translation always wins: as soon as upstream has a text for a key, the build uses it and ignores the fork's. The best place to improve a translation is therefore upstream's Weblate project; a mistake in a fill text can also be reported in this repository.

- `web/src/lib/fork/i18n-fill/locales/<locale>.json` holds the fill texts, one entry per key (`admin.image_effort` for a key inside the group `admin`), each with its `value` and a short hash of the English text it was translated from (`english`). Languages with less than half of upstream's strings translated have no file, and neither do the keys listed in `keepUpstreamKeys`.
- The build uses a fill text only when upstream's file has no text for the key, `i18n/en.json` has the key, and its English text still has the stored hash. Otherwise the app shows upstream's text, or English. The web build does this with a Vite plugin (`web/src/lib/fork/i18n-fill/vite-plugin.ts`) that runs before the one of the overlay, and the mobile translation codegen writes the filled files to `mobile/.dart_tool/i18n-fill` before it applies the overlay, so a filled text names Allamiro Photos under the same rules. Each language stays a file of its own, and the web app loads only the chosen language and English.
- `node web/src/lib/fork/i18n-fill/cli.ts check i18n` checks the fill texts. It fails when the placeholders, tags or select options differ from English, when a plural form does not exist in the language, when the overlay could not replace the name, and when a key is listed in `keepUpstreamKeys`. It only reports what a change by upstream leaves unused, so that the change never stops a merge of upstream: a key that upstream translates by now, a key whose English text changed, a key that is no longer in `i18n/en.json`, and a locale that upstream deleted. The apps then show upstream's text, or English. Those entries can be removed; for a changed English text, translate it again and set `english` to the new hash (`hashEnglish` in `i18n-fill.ts`). The check runs in the same places as the check of the overlay. Removing a whole file also means lowering `WEB_I18N_FILL_TESTS` in `fork-regression.yml` by one.

FUTO Backups stays exactly as upstream ships it. Its own screens, such as the Backups page, the "Set up Backups" button and the "Not backed up" notice, take their texts from the `@futo-org/backups-orchestrator-ui` package, which the overlay never touches, and the keys of `i18n/*.json` that only FUTO Backups uses are listed in `keepUpstreamKeys`; the check fails if one of them is added to `keys`. Strings about the upstream project keep the name Immich too: the purchase and supporter texts, FUTO, "Official Immich Resources", My Immich, the support texts, "What's new", the administration texts that describe the server software, and links to upstream's documentation. To rename another string, add its key to `keys` and run the check; it lists the locales that need an override.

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

Every image names this repository as its source. The About dialog and `/api/server/about` link to this repository, to the workflow run that built the image and to the commit; the build rewrites those lines of `server/Dockerfile` with `.github/fork/rebrand-dockerfile.sh` before building. The version shown there links to this repository's release of that version, `vX.Y.Z-fork.N`; a server whose version has no fork suffix, such as a build of `main`, links to the list of this repository's releases instead. The image labels say the same: `org.opencontainers.image.title` is "Allamiro Photos (unofficial fork of Immich)" (copies of releases built before the rename keep their old title, see above), `io.github.allamiro.fork.unofficial` is `true`, `io.github.allamiro.fork.base` names the upstream release (or the upstream `main` commit) the build is based on, and `org.opencontainers.image.revision` is the commit.

A `vX.Y.Z-fork.N` build uses the same database schema as upstream release `vX.Y.Z`, because the fork adds no migration. An `edge` build follows upstream development, whose migrations only move forward. Use a separate test instance or back up your database before trying it.

## Quick start

Put the newest stable fork release on the server image in upstream's `docker-compose.yml`, and set `IMMICH_VERSION` in `.env` to the upstream release it is built on, so that the machine-learning container runs the same version. Leave everything else as it is:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:v3.4.3-fork.1
```

```dotenv
IMMICH_VERSION=v3.4.3
```

`latest` follows the newest stable release as well; with it, change `IMMICH_VERSION` when the release notes name a new upstream base.

## Releases

Each `vX.Y.Z-fork.N` tag has a GitHub release in this repository: <https://github.com/allamiro/immich/releases>. Its notes are written by the build from facts: the upstream release it is based on, the fork commit and its changes, the image digest and platforms. Upstream's release notes describe upstream's changes only. Android APKs are attached to the same release only when they are signed with this repository's release keystore.

When a stable release becomes `latest`, the job "Point the quick start at the release" of Fork Build Image checks out the default branch, runs `.github/fork/quick-start.sh` with the release tag, and commits the new values of the Quick start blocks in `.github/README.md` and this file as github-actions[bot], with the message `docs(fork): point the quick start at vX.Y.Z-fork.N`. The script changes only the image line and the `IMMICH_VERSION` line inside the fenced blocks under the heading Quick start, refuses a file that has not exactly one of each there, and changes neither file when one of them already names a newer release. The job pushes nothing when the values are already current, and refuses to push a change to any other file.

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

Such a build keeps upstream's links in the About dialog, except the version, which links to this repository's releases. To point them at this repository, run `.github/fork/rebrand-dockerfile.sh server/Dockerfile allamiro/immich <run id> <commit> allamiro-photos-server` first and do not commit the changed `server/Dockerfile`.

## Mobile apps

Mobile builds of both lines are named Allamiro Photos and use the fork's icon. Builds of fork releases (the `vX.Y.Z-fork.N` tags and the release branch `fork/v3.4`) also have their own identifiers, so they install next to the official Immich app instead of replacing it. Builds of `main` keep upstream's identifiers (`app.alextran.immich`), so they cannot be installed next to the official app.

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

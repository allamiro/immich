# About Allamiro Photos

Allamiro Photos is an unofficial, personal fork of Immich ([immich-app/immich](https://github.com/immich-app/immich)). It is not affiliated with or endorsed by FUTO or the Immich team, and they do not support it. For the official project, use the upstream repository and its documentation.

## Name

IMMICH is a trademark of FUTO, and the code license (AGPL-3.0) grants no trademark rights. This fork therefore has its own name, Allamiro Photos, and the fork's own pages (the front page `.github/README.md`, this file, the release notes and the download statistics page) do not use Immich's logo. The fork has its own logo, a fan of three photo prints, shown on the front page and the download statistics page and used as the launcher and notification icon of the mobile apps built from this line. Upstream's `README.md` in the repository root is upstream's file and keeps Immich's logo. The fork uses the word Immich only to say what it is based on: "Allamiro Photos is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team." The repository keeps its name `allamiro/immich`, and the mobile apps keep their identifiers, because changing those would break links and force a reinstall. The web app, the emails the server sends and the splash screen, screens and widgets of the mobile app show the fork's logo, and page titles, emails, widgets and the interface texts in every language name the fork. FUTO Backups' own texts stay as upstream ships them, and Immich's purchase and supporter screens keep Immich's logo because they sell FUTO's product. Fork releases up to v3.4.2-fork.1 have a launcher icon derived from upstream's logo.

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
- **Backported upstream fixes** on this stable line: fixes already merged on upstream `main` but not on upstream `release/v3.4`, listed below.

Everything else is upstream code. The fork merges upstream regularly, and conflicts are tracked as issues in this repository.

When some of the selected assets are already in the target album, the apps ask first: move all of them (the ones already there only leave this album), skip those, or cancel. When all of them are already there, the choice is to remove them from this album or keep them in both. The message after the move says what happened to each group. In the web app, adding assets to an album they are already in says so instead of reporting success, as the mobile app already did.

## Feature tests

Fork Sync Upstream calls two workflows after every merge of upstream, and both must be green before a release is tagged or a build starts. They also run on pull requests that touch the feature.

- **Fork Regression** (`fork-regression.yml`) runs, each as its own job: the OpenAPI clients (`mise //:open-api`, failing when the committed spec or SDK differ or the move operation is gone), the server (lint, type check, the album and album-move unit specs, and the medium specs against a real Postgres), the web app (type check, eslint on the feature files, the unit specs of the move query, the move flow, the duplicates dialog and the add-to-album duplicates toast, and the move Playwright spec against the production build with a mocked API), the mobile app (codegen, the Dart analyzer, every test that mentions the move, and the OpenAPI patch coverage test against upstream's spec), and the album and album-move end-to-end specs against the Docker stack. Every test step also checks that at least the expected number of move tests ran, using the counts in the workflow's `env`, so deleting or skipping a test fails the job.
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

## Backported upstream fixes

This line follows upstream's `release/v3.4`. The fixes below are merged on upstream `main` but not on `release/v3.4`, so they were cherry-picked onto this line with their original authors (`git cherry-pick -x`, so each commit names the upstream commit it came from). Remove a row once this line's upstream base contains the fix, for example after a later upstream v3.4.x release or when the line moves to the next upstream minor release; the fix then comes in with the regular merge.

| Upstream PR | Upstream commit | Fix | Fork issue | Backported |
| --- | --- | --- | --- | --- |
| `upstream PR 33588` | `aad08d76c` | Web: workflow number fields without a precision, such as the geolocation filter's coordinates and distance, accept decimals | [#63](https://github.com/allamiro/immich/issues/63) | 10 December 2026 |
| `upstream PR 31407` | `4363d029d` | Server: transcoding keeps the source timestamps of variable-frame-rate video, so transcoded HDR videos no longer stutter | [#30](https://github.com/allamiro/immich/issues/30) | 10 December 2026 |
| `upstream PR 33481` | `08fe0470f` | Mobile: preload only the preview of big neighbouring photos | [#28](https://github.com/allamiro/immich/issues/28) | 10 December 2026 |
| `upstream PR 33513` | `645d2b8fd` | Mobile: skip loading the original when the local preview is already full size | [#28](https://github.com/allamiro/immich/issues/28) | 10 December 2026 |
| `upstream PR 33584` | `b4ae842fc` | Mobile: dispose image frames in the photo view | [#28](https://github.com/allamiro/immich/issues/28) | 10 December 2026 |
| `upstream PR 33775` | `1d0ff3e8d` | Mobile: decode big originals one at a time on iOS | [#28](https://github.com/allamiro/immich/issues/28) | 10 December 2026 |
| `upstream PR 33830` | `0bdedb2af` | Mobile: wait for the frame before the next big decode | [#28](https://github.com/allamiro/immich/issues/28) | 10 December 2026 |
| `upstream PR 33865` | `264db34ec` | Mobile: drop big originals from the image cache | [#28](https://github.com/allamiro/immich/issues/28) | 10 December 2026 |
| `upstream PR 32622` | `025ba3cc8` | Server: a shared link created through the API without `allowUpload` no longer allows uploads. The web and mobile forms already sent the value, so only API clients that leave it out see a change | none | 10 December 2026 |
| `upstream PR 33682` | `2b39051d6` | Server: the debug request log masks session keys, shared link keys, slugs, API keys and OAuth codes in query parameters, and the verbose body log masks more credential fields | none | 10 December 2026 |
| `upstream PR 32820` | `b1414c7d4` | Server: the mobile sync stream reads every sync type from one database snapshot, so it no longer sends an asset's exif or album link without the asset or album when they change during a sync, which failed the app's sync with a foreign key error | [#36](https://github.com/allamiro/immich/issues/36) | 10 December 2026 |
| `upstream PR 34377` | `23eb00fd7` | Server: the mobile sync no longer skips a change that was written earlier but committed later than one the app already has. A skipped photo was not sent again until it changed, so its exif, album link or album cover then failed the app's sync with a foreign key error | [#36](https://github.com/allamiro/immich/issues/36), [#64](https://github.com/allamiro/immich/issues/64), [#65](https://github.com/allamiro/immich/issues/65) | 22 December 2026 |
| `upstream PR 34399` | `3a7d1f9e4` | Server: a first sync that was interrupted for more than 30 days starts again from the beginning, so the app no longer keeps photos that were deleted in the meantime | none | 22 December 2026 |
| `upstream PR 34402` | `5bbb64c2c` | Server: merging people or changing the face cluster also removes the old person from the app | none | 22 December 2026 |
| `upstream PR 34398` | `be9eefbcb` | Mobile: asset metadata with numeric coordinates or an unreadable date, written through the API by something other than the app, no longer stops the sync | none | 22 December 2026 |
| `upstream PR 34404` | `f8b0bde19` | Mobile: after a sync reset or a new login, backup albums are linked again to the server album with the same name, so new photos are added to it again | none | 22 December 2026 |
| `upstream PR 34403` | `1ed808e53` | Mobile: a city in Places no longer shows photos of a former partner or of a shared album you left | none | 22 December 2026 |
| `upstream PR 34292` | `40a926ebe` | Mobile: the login screen no longer says the server version is incompatible when it could not read the version | none | 22 December 2026 |
| `upstream PR 32860` | `0fd92de2f` | Server: a job whose handler throws is marked as failed, so it is listed and can be retried instead of counting as completed | none | 24 December 2026 |
| `upstream PR 33495` | `9eaf76723` | Server: clearing the failed jobs of a queue removes all of them, not only the first 1,000 | none | 24 December 2026 |
| `upstream PR 33270` | `d7ef56649` | Server: person thumbnails follow the rotation and mirroring made in the photo editor | none | 24 December 2026 |
| `upstream PR 33776` | `cb8e5e203` | Server: the edits of a photo are always applied in the order they were made | none | 24 December 2026 |
| `upstream PR 33834` | `85bc8f0ff` | Server: saving a face embedding that already exists replaces it instead of failing the face detection job | none | 24 December 2026 |
| `upstream PR 34160` | `6aa68f4b5` | Server: an empty file that is rejected on upload no longer stays in the upload folder | none | 24 December 2026 |
| `upstream PR 34218` | `3934c3005` | Server: a new version of a plugin replaces the installed one instead of failing | none | 24 December 2026 |
| `upstream PR 34156` | `3fbf021d5` | Server: workflow number fields without a precision are no longer sent to clients with a precision of 1 | none | 24 December 2026 |
| `upstream PR 34185` | `48a9aced2` | Server: software transcoding names its video encoder, so FFmpeg cannot pick a different one for the codec | none | 24 December 2026 |
| `upstream PR 34182` | `aaff82a6c` | Server: duplicate detection no longer rewrites every photo of a duplicate group when another photo joins it | none | 24 December 2026 |
| `upstream PR 34476` | `ca99c08a4` | Server: a video whose AAC profile FFmpeg does not know no longer fails to be saved | none | 24 December 2026 |
| `upstream PR 34164` | `b30fdb510` | Server: when a file of a watched external library disappears, its asset goes to the trash as offline instead of being deleted for good. Adapted to this line together with `upstream PR 34243` | none | 24 December 2026 |
| `upstream PR 34243` | `4c79f18ed` | Server: an offline asset of a watched external library comes back when its file does. An asset that was already in the trash stays there | none | 24 December 2026 |
| `upstream PR 34466` | `182600190` | Server: files downloaded through the asset files API are sent with their own content security policy. Adapted to this line with the decorator from `upstream PR 33344` | none | 24 December 2026 |
| `upstream PR 33047` | `ce21de370` | Web: the city filter in search offers Unknown, to find photos without a city | none | 24 December 2026 |
| `upstream PR 33258` | `dd937c55a` | Web: submitting the change password page saves the new password instead of reloading the page | none | 24 December 2026 |
| `upstream PR 33517` | `6cb9719f3` | Web: when saving a location in the geolocation utility fails, an error is shown and the selection is kept | none | 24 December 2026 |
| `upstream PR 33519` | `1082e2fd6` | Web: a photo deleted in another tab or on another device disappears from the open folder | none | 24 December 2026 |
| `upstream PR 33543` | `122f4db44` | Web: after closing a photo, keyboard focus returns to its thumbnail in the timeline | none | 24 December 2026 |
| `upstream PR 33542` | `ce18fd962` | Web: closing a photo returns to its place in the timeline when the memories row is shown, instead of being off by the height of that row | none | 24 December 2026 |
| `upstream PR 33299` | `a51a43856` | Web: pressing Escape in the photo editor with unsaved changes asks for confirmation first | none | 24 December 2026 |
| `upstream PR 33984` | `4adb1502a` | Web: the timeline of a person keeps loading after switching from another person | none | 24 December 2026 |
| `upstream PR 33985` | `741262be6` | Web: a timeline that is closed while it is still loading no longer keeps listening for changes | none | 24 December 2026 |
| `upstream PR 34168` | `84e0dfc23` | Web: photos in the timeline can be clicked again after closing a photo that was opened before the timeline had a width | none | 24 December 2026 |
| `upstream PR 32965` | `810807420` | Mobile: signing out also deletes the app's cookies | none | 24 December 2026 |
| `upstream PR 32989` | `34fe11d5d` | Mobile: files left over from sharing, when the app was closed with the share sheet open, are deleted at the next start | none | 24 December 2026 |
| `upstream PR 33034` | `87ef89504` | Mobile: a link to a photo in the trash opens it with the trash actions, and a link to a locked photo opens nothing | none | 24 December 2026 |
| `upstream PR 32966` | `f47772202` | Mobile: a value that was removed from the app's store is also removed from its cache | none | 24 December 2026 |
| `upstream PR 33107` | `b5218a0a4` | Mobile: the Android app no longer caches error and redirect answers, so a photo that failed once loads when it is available again | none | 24 December 2026 |
| `upstream PR 33196` | `6053fe60a` | Mobile: a redirect to a relative address no longer crashes the Android app | none | 24 December 2026 |
| `upstream PR 33442` | `f005e0ce4` | Mobile: background work that reuses a worker reads the current store instead of a closed one | none | 24 December 2026 |
| `upstream PR 33242` | `557c85448` | Mobile: photos stay selected when their upload finishes | none | 24 December 2026 |
| `upstream PR 33489` | `77f829bdb` | Mobile: trimming the app log keeps the newest entries instead of deleting all of them | none | 24 December 2026 |
| `upstream PR 33477` | `e62681c82` | Mobile: the login screen asks before it follows a server address that redirects to another one, and changes from http to https by itself | none | 24 December 2026 |
| `upstream PR 33596` | `2b6cfc2a9` | Mobile: the date and time editor uses the time zone offset of the picked date, for example summer time in July, instead of today's | none | 24 December 2026 |
| `upstream PR 33981` | `e93845690` | Mobile: decode big originals that are on the device one at a time on iOS | none | 24 December 2026 |
| `upstream PR 34014` | `e1aee9043` | Mobile: the Android app applies a changed backup delay to its background backup | none | 24 December 2026 |
| `upstream PR 33006` | `a066b56f2` | Mobile: the app is built with Flutter 3.47.9 instead of 3.47.2 | none | 24 December 2026 |

The six mobile fixes for the iOS crash on very large originals depend on each other and were applied in this order. Upstream's follow-up `upstream PR 33981` (big local originals) was added later and builds on them.

`upstream PR 34014` raises the version of the app's stored settings from 28 to 29. Upstream v4.0.1 uses the same number for the same step, so a later update to it does not skip or repeat anything.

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

To use it, replace the server image in the upstream `docker-compose.yml` and leave everything else as it is:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:latest
```

## Releases

Each `vX.Y.Z-fork.N` tag has a GitHub release in this repository: <https://github.com/allamiro/immich/releases>. Its notes are written by the build from facts: the upstream release it is based on, the fork commit and its changes, the image digest and platforms. Upstream's release notes describe upstream's changes only. Android APKs are attached to the same release only when they are signed with this repository's release keystore.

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

The mobile app of this fork is named Allamiro Photos and has its own identifiers, so it installs next to the official Immich app instead of replacing it:

| Platform | Release | Debug |
| --- | --- | --- |
| Android application id | `io.github.allamiro.immichfork` | `io.github.allamiro.immichfork.debug` |
| iOS bundle id | `io.github.allamiro.immichfork` | `io.github.allamiro.immichforkdev` |

There are no store builds. Every build is made locally or by this repository's workflow and signed with whatever key the builder has. Without a release keystore, a release APK is signed with the Android debug key, which is public; never distribute such an APK, and sign builds you share with your own keystore. The workflow attaches APKs to a GitHub release only when they are signed with the repository's release keystore. iOS builds are signed with your own Apple team.

Known overlaps with the official app when both are installed:

- Both apps register the `immich://` URL scheme and the `app.immich` scheme used for the OAuth login callback, because servers register `app.immich:///oauth-callback`. Android then asks which app should open the link; on iOS which app opens it is undefined.
- Universal links and passkeys for `my.immich.app` do not work with the fork's identifiers.
- A free Apple Personal Team may refuse the Associated Domains capability; remove it from your local signing setup if Xcode rejects it.

## Reporting problems

Open an issue in this repository: <https://github.com/allamiro/immich/issues>. Do not report problems with this fork to the upstream project.

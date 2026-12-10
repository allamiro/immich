# About Allamiro Photos

Allamiro Photos is an unofficial, personal fork of Immich ([immich-app/immich](https://github.com/immich-app/immich)). It is not affiliated with or endorsed by FUTO or the Immich team, and they do not support it. For the official project, use the upstream repository and its documentation.

## Name

IMMICH is a trademark of FUTO, and the code license (AGPL-3.0) grants no trademark rights. This fork therefore has its own name, Allamiro Photos, and the fork's own pages (the front page `.github/README.md`, this file, the release notes and the download statistics page) do not use Immich's logo. The fork has its own logo, a fan of three photo prints, shown on the front page and the download statistics page. Upstream's `README.md` in the repository root is upstream's file and keeps Immich's logo. The fork uses the word Immich only to say what it is based on: "Allamiro Photos is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team." The repository keeps its name `allamiro/immich`, and the mobile apps keep their identifiers, because changing those would break links and force a reinstall. The web app inside the image is still upstream's interface and shows upstream's name and logo in some places. Fork releases up to v3.4.2-fork.1, and this line's mobile builds until the fork's own icon replaces it, have a launcher icon derived from upstream's logo.

The fork is published under the same license as upstream, the GNU Affero General Public License v3 (see [LICENSE](LICENSE)). All upstream copyright notices are unchanged. The source for every published image or app build is this repository, at the commit named in the image tag.

There is no warranty and no support. Use it at your own risk, and back up your data first.

## What is different from upstream

Changes begin on 14 November 2026.

- **Move to album.** Select assets in an album and move them to another existing or new album in one step. The server adds the assets to the target album and removes them from the source album in a single database transaction, so a failed request moves nothing. The endpoint is `PUT /albums/{id}/assets/move`. It is available in the web app and the mobile app. The feature adds no database migration.
- **Fork automation** in `.github/workflows/fork-*.yml`: image builds, a scheduled merge of upstream, and regression and mutation tests that check Move to album after every merge.
- **Carried upstream pull requests** that are approved but not yet merged upstream are listed in [.github/fork/upstream-prs.md](.github/fork/upstream-prs.md). Each is dropped once upstream merges it.
- **Backported upstream fixes** on this stable line: fixes already merged on upstream `main` but not on upstream `release/v3.4`, listed below.

Everything else is upstream code. The fork merges upstream regularly, and conflicts are tracked as issues in this repository.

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

The six mobile fixes for the iOS crash on very large originals depend on each other and were applied in this order. Upstream's follow-up `upstream PR 33981` (big local originals) is not merged upstream yet and is not included.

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

Such a build keeps upstream's links in the About dialog. To point them at this repository, run `.github/fork/rebrand-dockerfile.sh server/Dockerfile allamiro/immich <run id> <commit> allamiro-photos-server` first and do not commit the changed `server/Dockerfile`.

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

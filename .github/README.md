<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/hero-dark.svg">
    <img src="fork/readme/hero-light.svg" alt="Allamiro Photos: an unofficial fork of Immich" width="800">
  </picture>
</p>

<p align="center">
  <a href="https://allamiro.github.io/immich/stats/"><img alt="Image downloads by other people" src="https://img.shields.io/endpoint?url=https://allamiro.github.io/immich/badges/downloads.json"></a>
  <a href="https://github.com/allamiro/immich/releases"><img alt="Latest fork release" src="https://img.shields.io/endpoint?url=https://allamiro.github.io/immich/badges/latest-release.json"></a>
  <a href="https://github.com/immich-app/immich/releases"><img alt="Upstream release the fork is based on" src="https://img.shields.io/endpoint?url=https://allamiro.github.io/immich/badges/upstream-base.json"></a>
  <a href="https://github.com/allamiro/immich/actions/workflows/fork-sync-upstream.yml"><img alt="Fork Sync Upstream" src="https://github.com/allamiro/immich/actions/workflows/fork-sync-upstream.yml/badge.svg"></a>
  <a href="https://github.com/allamiro/immich/actions/workflows/fork-build-image.yml"><img alt="Fork Build Image" src="https://github.com/allamiro/immich/actions/workflows/fork-build-image.yml/badge.svg"></a>
</p>

Allamiro Photos is an unofficial fork of [Immich](https://github.com/immich-app/immich). It is not affiliated with or endorsed by FUTO or the Immich team. It adds **Move to album** and otherwise follows upstream, which is merged in regularly.

## What this fork adds

Select photos in an album and move them to another album in one step, in the web app and the mobile app. The photos are added to the target and removed from the source together, so a failed move changes nothing.

<table>
  <tr>
    <td width="60%"><img src="fork/readme/move-to-album-menu.png" alt="Album selection menu with Move to album directly above Remove from album"></td>
    <td width="40%"><img src="fork/readme/move-to-album-picker.png" alt="Album picker titled Move to album, listing the other albums"></td>
  </tr>
  <tr>
    <td>Move to album sits above Remove from album.</td>
    <td>Pick the target album, or create a new one.</td>
  </tr>
</table>

## Fork and upstream

|                  | This fork                                                                                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Same as upstream | All other features. A `vX.Y.Z-fork.N` release has the database schema of upstream `vX.Y.Z`, and the official mobile apps work with it as with upstream `vX.Y.Z`. |
| Move to album    | Added to the server, web app and mobile app.                                                                                                                     |
| Version label    | The server shows `X.Y.Z-fork.N` in About.                                                                                                                        |
| Mobile app       | Builds of release tags and of `fork/v3.4` are named Allamiro Photos and install next to the official app. Builds of `main` keep upstream's app identity.         |
| Builds           | This repository's workflows build the image, merge upstream and test Move to album after every merge.                                                            |

## Quick start

Pick a fork release `vX.Y.Z-fork.N` from [Releases](https://github.com/allamiro/immich/releases) and put its tag on the server image in upstream's `docker-compose.yml`:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:vX.Y.Z-fork.N
```

The image used to be called `ghcr.io/allamiro/immich-server-allamiro`. That name gets the same images until 9 June 2027 and no updates after that date, so switch to the new name.

In `.env`, set `IMMICH_VERSION=vX.Y.Z`, the upstream release of that fork release, so that the machine-learning container runs the same version. Keep everything else. Back up your database before you switch.

## Links

- [FORK.md](../FORK.md): image tags, verifying an image, mobile builds
- [Releases](https://github.com/allamiro/immich/releases) and [download stats](https://allamiro.github.io/immich/stats/)
- Upstream: [README.md in this repository](../README.md), [immich-app/immich](https://github.com/immich-app/immich)
- Problems with this fork: [issues here](https://github.com/allamiro/immich/issues), never upstream

## Support

- Support this fork's work: [Buy Me a Coffee](https://buymeacoffee.com/pcileky2q) takes a card and needs no account; [GitHub Sponsors](https://github.com/sponsors/allamiro) offers monthly tiers and needs a GitHub login. Both pay the fork's maintainer, not the Immich team, and do not buy an Immich supporter key.
- Support Immich itself: [buy a supporter key from the Immich team](https://buy.immich.app/).

Allamiro Photos is not affiliated with or endorsed by FUTO or the Immich team. Licensed under [AGPL-3.0](../LICENSE), like upstream, with no warranty.

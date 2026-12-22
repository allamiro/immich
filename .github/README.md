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
  <a href="https://github.com/allamiro/immich/actions/workflows/test.yml?query=branch%3Amain"><img alt="Result of the tests on the main branch" src="https://img.shields.io/github/actions/workflow/status/allamiro/immich/test.yml?branch=main&event=push&label=Tests"></a>
  <a href="https://github.com/allamiro/immich/actions/workflows/fork-build-image.yml"><img alt="Fork Build Image" src="https://github.com/allamiro/immich/actions/workflows/fork-build-image.yml/badge.svg?branch=main"></a>
</p>

Allamiro Photos is an unofficial fork of [Immich](https://github.com/immich-app/immich), the self-hosted photo and video library. It is not affiliated with or endorsed by FUTO or the Immich team. It adds the features below and merges upstream in regularly.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/overview-dark.webp">
    <img src="fork/readme/overview-light.webp" alt="Allamiro Photos in a desktop browser and at phone width: photos of food and of Japan, grouped by day" width="100%">
  </picture>
</p>

<p align="center">
  <a href="#what-this-fork-adds">What this fork adds</a> ·
  <a href="#features">All features</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#support">Support</a>
</p>

## What this fork adds

### Move photos to another album

Select photos in an album and choose **Move to album**. They are added to the other album and removed from this one together, so a failed move changes nothing. If some of them are already in the other album, you are asked what to do with those first.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/move-to-album-menu-dark.webp">
    <img src="fork/readme/move-to-album-menu-light.webp" alt="Three photos selected in an album, and the menu open at Move to album" width="49%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/move-to-album-picker-dark.webp">
    <img src="fork/readme/move-to-album-picker-light.webp" alt="The Move to album window with a search box, New Album and the most recent albums" width="49%">
  </picture>
</p>

You can also move photos straight from Photos. They are added to the album and archived, so they leave your timeline. Both ways work in the web app and the mobile app. In the web app, the menu of an opened photo has **Move to album** too.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/move-to-album-viewer-dark.webp">
    <img src="fork/readme/move-to-album-viewer-light.webp" alt="An opened photo of Manarola, and its menu open at Move to album" width="70%">
  </picture>
</p>

### Merge two albums

Choose **Merge into another album** in the menu of an album. All its photos move to the album you pick, and the empty album is deleted. The photos stay in your library. Merging is in the web app, for albums that you own and have not shared.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/merge-album-dark.webp">
    <img src="fork/readme/merge-album-light.webp" alt="The question Merge into Iceland ring road?, which says that the photos move and that the empty album is deleted" width="70%">
  </picture>
</p>

### Albums by country

Group the Albums page by the country where the photos were taken. Albums with photos from more than one country are listed under **Several places**, and albums without a location under **No location**.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/albums-by-country-dark.webp">
    <img src="fork/readme/albums-by-country-light.webp" alt="The Albums page with albums under the headings Canada and Iceland, and the grouping menu open at Group by country" width="100%">
  </picture>
</p>

### A map that stays on your server

The world map is part of the server: countries, large lakes and major cities, in light and dark. Opening it sends no request to an outside map service. If you want street-level detail, an administrator can set the address of another map style.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/offline-map-dark.webp">
    <img src="fork/readme/offline-map-light.webp" alt="The Map page showing Europe with country and city names, and photos placed where they were taken" width="100%">
  </picture>
</p>

### RAW and JPEG as one photo

If your camera saves each photo as RAW and JPEG, the pair can be shown as one stack with the JPEG on top. This is off until you turn it on in your account settings. **Stack existing pairs** does the same for photos you uploaded earlier.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/raw-jpeg-stacks-dark.webp">
    <img src="fork/readme/raw-jpeg-stacks-light.webp" alt="The Stacks settings: a switch for stacking RAW and JPEG pairs automatically, and the button Stack existing pairs" width="70%">
  </picture>
</p>

### Search results by date

Search results in the web app can be ordered newest first or oldest first, and are then grouped by day.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="fork/readme/search-by-date-dark.webp">
    <img src="fork/readme/search-by-date-light.webp" alt="Search results for the country Japan, newest first, grouped by day" width="70%">
  </picture>
</p>

### Smaller changes

- **Updates:** the server looks for new versions in this fork's releases, through `api.github.com`, and not in Immich's. You can turn this off.
- **Free up space:** before the mobile app removes photos from your phone, it checks that the server still has them.
- **Restarts:** the web page comes back by itself after the server restarts.
- **Fixes carried early:** the fork includes fixes that are still waiting to be merged by Immich. They are listed in [upstream-prs.md](fork/upstream-prs.md).
- **Name and logo:** the web app, the mobile app and the emails use the fork's own name and logo.
- **Donations:** the sidebar links to this fork's donation page instead of Immich's supporter key. Any user can hide the link.

[FORK.md](../FORK.md) describes the changes in detail.

## Features

Most of these features are Immich's work. The rows marked "this fork" were added here.

| Feature                                                  | Mobile | Web |
| -------------------------------------------------------- | ------ | --- |
| Upload and view photos and videos                        | Yes    | Yes |
| Automatic backup, also in the background                 | Yes    | No  |
| Choose which phone albums to back up                     | Yes    | No  |
| Skip photos that are already uploaded                    | Yes    | Yes |
| Free up space on the phone                               | Yes    | No  |
| Albums and shared albums                                 | Yes    | Yes |
| Move photos to another album (this fork)                 | Yes    | Yes |
| Merge two albums (this fork)                             | No     | Yes |
| Group albums by country (this fork)                      | No     | Yes |
| Partner sharing                                          | Yes    | Yes |
| Public links                                             | Yes    | Yes |
| Search by text, people, places and camera                | Yes    | Yes |
| Search results by date (this fork)                       | No     | Yes |
| Search for text inside photos                            | Yes    | Yes |
| People, found by their faces                             | Yes    | Yes |
| Map                                                      | Yes    | Yes |
| Built-in offline map (this fork)                         | Yes    | Yes |
| Memories from past years                                 | Yes    | Yes |
| Favorites and archive                                    | Yes    | Yes |
| Locked folder                                            | Yes    | Yes |
| Folder view                                              | Yes    | Yes |
| Tags                                                     | No     | Yes |
| Stacks                                                   | Yes    | Yes |
| Settings for RAW and JPEG stacks (this fork)             | No     | Yes |
| RAW files                                                | Yes    | Yes |
| Live photos and motion photos                            | Yes    | Yes |
| 360 degree photos                                        | No     | Yes |
| Edit photos: crop and rotate                             | Yes    | Yes |
| Download to the device                                   | Yes    | Yes |
| Slideshow                                                | Yes    | Yes |
| Google Cast                                              | Yes    | Yes |
| Home screen widgets                                      | Yes    | No  |
| Find duplicates and large files                          | No     | Yes |
| Sign in with OAuth                                       | Yes    | Yes |
| Create API keys                                          | No     | Yes |
| Administration: users, jobs, storage, external libraries | No     | Yes |

## Fork and upstream

|                      | This fork                                                                                                                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Based on             | Immich's own releases, with the changes above. Everything else is Immich's code.                                                                                                                                  |
| Database             | A `vX.Y.Z-fork.N` release has the database schema of upstream `vX.Y.Z`. The fork adds no migration.                                                                                                               |
| Official mobile apps | They work with a fork release as with upstream `vX.Y.Z`, except that their map stays empty with the built-in map. To fill it, set the address of another map style.                                               |
| Mobile app           | Signed Android files are attached to each release. They are named Allamiro Photos and install next to the official app. Builds of `main` keep upstream's app identifiers, so they cannot be installed next to it. |
| Version label        | The server shows `X.Y.Z-fork.N` in About.                                                                                                                                                                         |
| Builds               | This repository's workflows build the image, merge upstream and test Move to album after every merge.                                                                                                             |

## Quick start

Start from upstream's [`docker-compose.yml` and `.env`](https://docs.immich.app/install/docker-compose) and change two lines. Back up your database first.

In `docker-compose.yml`, the server image:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:v3.4.2-fork.12
```

In `.env`, the upstream release that fork release is built on:

```dotenv
IMMICH_VERSION=v3.4.2
```

Both are needed because only the server comes from this fork: the machine-learning container is upstream's image, and it must run the same upstream version.

- To always follow the newest fork release, use `:latest` instead, and change `IMMICH_VERSION` when the release notes name a new upstream base.
- `:edge` is for testing on a separate test server only. It follows upstream development, does not match the `IMMICH_VERSION` above, and may change the database so that a release can no longer open it.
- The old image name `ghcr.io/allamiro/immich-server-allamiro` gets the same images until 9 June 2027 only. Switch to the name above.

[All releases](https://github.com/allamiro/immich/releases)

## Links

- [FORK.md](../FORK.md): image tags, verifying an image, mobile builds
- [Releases](https://github.com/allamiro/immich/releases) and [download stats](https://allamiro.github.io/immich/stats/)
- Upstream: [README.md in this repository](../README.md), [immich-app/immich](https://github.com/immich-app/immich)
- [Image credits](fork/readme/CREDITS.md): the sample photos in the screenshots
- Problems with this fork: [issues here](https://github.com/allamiro/immich/issues), never upstream

## Support

- Support this fork's work: [Buy Me a Coffee](https://buymeacoffee.com/pcileky2q) takes a card and needs no account; [GitHub Sponsors](https://github.com/sponsors/allamiro) offers monthly tiers and needs a GitHub login. Both pay the fork's maintainer, not the Immich team, and do not buy an Immich supporter key.
- Support Immich itself: [buy a supporter key from the Immich team](https://buy.immich.app/).

Allamiro Photos is not affiliated with or endorsed by FUTO or the Immich team. Licensed under [AGPL-3.0](../LICENSE), like upstream, with no warranty.

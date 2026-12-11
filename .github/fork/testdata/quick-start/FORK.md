# About Allamiro Photos

## Container image

| Tag             | Meaning                                                           |
| --------------- | ----------------------------------------------------------------- |
| `vX.Y.Z-fork.N` | A build of upstream release `vX.Y.Z` plus this fork's changes.    |
| `latest`        | The newest `vX.Y.Z-fork.N` build.                                 |
| `edge`, `main`  | The newest build of this fork's default branch, for testing only. |

## Quick start

Put the newest stable fork release on the server image in upstream's `docker-compose.yml`, and set `IMMICH_VERSION` in `.env` to the upstream release it is built on:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:v3.4.2-fork.1
```

```dotenv
IMMICH_VERSION=v3.4.2
```

## Verifying an image

```bash
gh attestation verify oci://ghcr.io/allamiro/allamiro-photos-server:v3.4.1-fork.1 -R allamiro/immich
```

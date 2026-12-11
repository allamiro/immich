# Allamiro Photos

## Fork and upstream

A `vX.Y.Z-fork.N` release has the database schema of upstream `vX.Y.Z`.

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:v3.4.1-fork.1
```

## Quick start

Start from upstream's `docker-compose.yml` and `.env` and change two lines. Back up your database first.

In `docker-compose.yml`, the server image:

```yaml
immich-server:
  image: ghcr.io/allamiro/allamiro-photos-server:v3.4.2-fork.1
```

In `.env`, the upstream release that fork release is built on:

```dotenv
IMMICH_VERSION=v3.4.2
```

- To always follow the newest fork release, use `:latest` instead.
- Not rewritten outside a fenced block: `image: ghcr.io/allamiro/allamiro-photos-server:v3.4.1-fork.1`

IMMICH_VERSION=v3.4.1

```bash
## Quick start
docker compose pull
```

### Older releases

```text
image: ghcr.io/allamiro/immich-server-allamiro:v3.4.1-fork.1
```

## Links

```dotenv
IMMICH_VERSION=v3.4.1
```

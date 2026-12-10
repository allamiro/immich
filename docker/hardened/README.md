# Hardened Docker Compose deployment

A Docker Compose example for Allamiro Photos that runs every long-lived container as a non-root user with a read-only root filesystem, no Linux capabilities, `no-new-privileges`, resource limits, log rotation and segmented networks. It uses the fork's server image `ghcr.io/allamiro/allamiro-photos-server` and upstream's unmodified machine-learning image of the matching upstream release, as described in [FORK.md](../../FORK.md#container-image).

This is an alternative to the upstream `docker/docker-compose.yml`, not a replacement for it. It is meant to sit behind a reverse proxy that terminates TLS.

## Files

| File                 | Purpose                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `docker-compose.yml` | The hardened stack.                                                                                          |
| `example.env`        | Every setting with its default. Copy it to `.env`.                                                           |
| `ml-egress.yml`      | Optional override that gives the machine-learning container internet access, so it can download models.      |
| `smoke-test.sh`      | Brings up a throwaway copy of the stack, checks every hardening setting and runs an upload, then removes it. |

## Usage

```bash
mkdir allamiro-photos && cd allamiro-photos
cp /path/to/docker/hardened/docker-compose.yml /path/to/docker/hardened/ml-egress.yml .
cp /path/to/docker/hardened/example.env .env
mkdir -m 0700 secrets
openssl rand -hex 24 > secrets/db_password
chmod 0644 secrets/db_password
docker compose up -d
```

Set `ALLAMIRO_VERSION` to a fork release (`vX.Y.Z-fork.N`) and `IMMICH_VERSION` to the upstream release it is based on (`vX.Y.Z`). The server listens on `127.0.0.1:2283`; point your reverse proxy at it. To listen on another address, set `PUBLISH_ADDRESS`, for example to the address of an interface that only the proxy can reach.

The database password is never in `.env`. It is read from the file `DB_PASSWORD_SECRET` (default `./secrets/db_password`) and mounted as a Compose secret into the server (`DB_PASSWORD_FILE`) and Postgres (`POSTGRES_PASSWORD_FILE`). The file is bind-mounted with its host permissions, so it must be readable by UID 1000 and UID 999 inside the containers: keep it `0644` inside a directory that is `0700` and owned by the administrator. Use only the characters `A-Za-z0-9`.

### Machine-learning models

The machine-learning container has no internet access, so it cannot download models on first use. To download them, start the stack once with the egress override, open the web app and run the Smart Search and Face Detection jobs (or search once), then start it again without the override:

```bash
docker compose -f docker-compose.yml -f ml-egress.yml up -d
docker compose -f docker-compose.yml up -d --remove-orphans
```

The models stay in the `model-cache` volume. Repeat this after changing the model in the administration settings. If you prefer on-demand downloads, keep `ml-egress.yml` in your command permanently.

### Moving an existing install

Upstream's containers run as root, so an existing upload library is owned by root. Stop the old stack, then give the library to the application user once before the first start:

```bash
sudo chown -R 1000:1000 /path/to/library
```

The Postgres data directory of the upstream stack is already owned by UID 999 and needs no change. Use the same `UPLOAD_LOCATION`, `DB_DATA_LOCATION`, `DB_USERNAME` and `DB_DATABASE_NAME` as before, and put the existing database password into the secret file.

## Hardening settings

| Setting                                                                       | Where                                                                    | Why                                                                                                                                                                                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user: 1000:1000` (`APP_UID`, `APP_GID`)                                      | server, machine learning                                                 | The application runs without root. The server image has the user `node` with UID 1000; the machine-learning image has no such user, which Python does not need.                                |
| `user: 999:999`                                                               | Postgres, Valkey                                                         | The images' own `postgres` and `valkey` users. Starting directly as them skips the entrypoints' root steps (`chown`, then `gosu`/`setpriv`), so no capability is needed.                       |
| `read_only: true`                                                             | every service                                                            | The container cannot change its own image, so a compromised process cannot plant files outside the paths below.                                                                                |
| `tmpfs: /tmp`                                                                 | server (1 GiB), machine learning (256 MiB), Postgres (64 MiB)            | Scratch space for ffmpeg, exiftool, gunicorn and Postgres. It is in memory and counts against the memory limit.                                                                                |
| `tmpfs: /var/run/postgresql`, `/etc/postgresql`                               | Postgres                                                                 | The socket and lock file, and the `postgresql.conf` that the image's entrypoint writes from its SSD or HDD template on every start.                                                            |
| volumes                                                                       | server `/data`, machine learning `/cache`, Postgres data, Valkey `/data` | The only persistent writable paths. Valkey keeps its job queue across restarts, as the upstream stack does.                                                                                    |
| `cap_drop: [ALL]`                                                             | every service                                                            | None of the long-running services needs a capability: they run as their own users and listen on ports above 1024.                                                                              |
| `cap_add: [CHOWN]`                                                            | `prepare-volumes` only                                                   | See the exception below.                                                                                                                                                                       |
| `security_opt: [no-new-privileges:true]`                                      | every service                                                            | Blocks privilege gain through setuid binaries.                                                                                                                                                 |
| networks `backend` and `ml`, both `internal: true`                            | Postgres, Valkey, machine learning                                       | No published ports and no route to the internet. Postgres and Valkey are on `backend`, machine learning on `ml`, so the machine-learning container cannot reach the database or the job queue. |
| network `public`                                                              | server only                                                              | The only network with a published port and internet access (OAuth, SMTP, version check).                                                                                                       |
| `ports: ${PUBLISH_ADDRESS:-127.0.0.1}:${PUBLISH_PORT:-2283}:2283`             | server                                                                   | Listens on the loopback address by default, so only a reverse proxy on the same host reaches it.                                                                                               |
| healthchecks and `depends_on` with `service_healthy`                          | every service                                                            | The server starts only after Postgres and Valkey answer, and every service reports its health to `docker compose ps`.                                                                          |
| `mem_limit`, `cpus`, `pids_limit` (`LIMIT_*`)                                 | every service                                                            | Caps memory, CPU and processes, so one service cannot starve the host or fork-bomb it.                                                                                                         |
| `logging: json-file`, `max-size`, `max-file` (`LOG_MAX_SIZE`, `LOG_MAX_FILE`) | every service                                                            | Rotates container logs so they cannot fill the disk.                                                                                                                                           |
| Compose secret `db_password`                                                  | server, Postgres                                                         | Keeps the password out of `.env`, `docker inspect` and the environment of the machine-learning container.                                                                                      |

## Exceptions

- **`prepare-volumes` runs as root.** It starts before every other service, runs `chown` on the top directory of each data location when its owner is wrong (`/data` and the model cache to `APP_UID:APP_GID`, the Postgres and Valkey data to `999:999`) and exits. It has no network, a read-only root filesystem, `no-new-privileges` and only `CAP_CHOWN`. It is needed because Docker creates new bind-mount directories as root, the machine-learning image has no `/cache` directory to give a new volume its owner, and the Postgres and Valkey entrypoints only fix ownership when they start as root. If you create the directories with the right owners yourself, you can delete the service and its `depends_on` entries. It never changes the owner of files inside a directory; see "Moving an existing install".
- **The machine-learning container cannot download models** without `ml-egress.yml`; see above.
- **The server keeps internet access**, because OAuth, SMTP and the version check need it. If you use none of them and your reverse proxy runs in a container, you can make `public` an internal network, attach the proxy to it and remove `ports`, because Docker publishes no ports on internal networks.
- **CPU limits cannot exceed the host.** Docker refuses to start a container whose `cpus` is higher than the number of CPUs of the host. The defaults (2 for the server, machine learning and Postgres) match Immich's minimum of two cores; set a `LIMIT_*_CPUS` value to `0` to remove that limit.
- **Hardware acceleration** (`hwaccel.transcoding.yml`, `hwaccel.ml.yml`) is not part of this example. Devices such as `/dev/dri` usually also need `group_add` with the host's `video` or `render` group, because the containers do not run as root.

No change to the server image is needed for any of this.

## Smoke test

```bash
docker/hardened/smoke-test.sh [extra compose files...]
```

It copies `example.env` into a temporary project directory, generates a database password, uses named volumes instead of the bind mounts, and brings the stack up as project `allamiro-hardened-smoke` on `127.0.0.1:2283`. It checks with `docker inspect` and `docker top` that every service has its user, a read-only root filesystem, the dropped and added capabilities, `no-new-privileges`, limits and log rotation, that no internal service publishes a port or reaches the internet, and that the machine-learning container cannot reach the database. It then creates an admin, disables machine learning, uploads a generated photo, waits for its thumbnail and preview, recreates the stack and checks that the asset and its thumbnails are still there, and fails if any log mentions a read-only or permission error. It removes the project and its volumes when it ends, unless `SMOKE_KEEP=1`.

| Variable                             | Default                   | Meaning                                             |
| ------------------------------------ | ------------------------- | --------------------------------------------------- |
| `SMOKE_PROJECT`                      | `allamiro-hardened-smoke` | Compose project name.                               |
| `SMOKE_ADDRESS`                      | `127.0.0.1`               | Address the server is published on.                 |
| `SMOKE_PORT`                         | `2283`                    | Port the server is published on.                    |
| `SMOKE_TIMEOUT`                      | `600`                     | Seconds to wait for the services to become healthy. |
| `SMOKE_KEEP`                         | `0`                       | `1` keeps the stack and its directory.              |
| `ALLAMIRO_VERSION`, `IMMICH_VERSION` | from `example.env`        | Image tags to test.                                 |

Extra compose files are added after the stack's own, for example to pin network subnets. It needs `docker` with Compose v2, `curl`, `jq` and `openssl`.

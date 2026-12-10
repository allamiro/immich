# Allamiro Photos security

Security features and hardening that Allamiro Photos adds on top of upstream Immich.

## Hardened deployment

`docker/hardened/` in the repository holds a Docker Compose example that runs the fork's server image and upstream's machine-learning image with these restrictions:

- The server and machine-learning containers run as UID 1000, Postgres and Valkey as their images' own UID 999. No long-running container runs as root.
- Every root filesystem is read-only. Only the data volumes and small `tmpfs` mounts (`/tmp`, and Postgres' socket and configuration directories) are writable.
- Every container drops all Linux capabilities and runs with `no-new-privileges`.
- Postgres and Valkey share one internal network, the machine-learning container has another. Neither network has published ports or internet access, and the machine-learning container cannot reach the database. Only the server is on a public network, and it is published on `127.0.0.1:2283` by default, for a reverse proxy in front of it.
- Every service has a healthcheck, and the server starts only after Postgres and Valkey are healthy.
- Every service has a memory, CPU and process limit and rotated logs. The `LIMIT_*`, `LOG_MAX_SIZE` and `LOG_MAX_FILE` variables override the defaults.
- The database password is a Compose secret, read by the server through `DB_PASSWORD_FILE` and by Postgres through `POSTGRES_PASSWORD_FILE`, never stored in `.env`.

To use it, copy `docker-compose.yml`, `ml-egress.yml` and `example.env` (as `.env`) from `docker/hardened/` into a new directory, set `ALLAMIRO_VERSION` to a fork release and `IMMICH_VERSION` to the upstream release it is based on, write a random password to `secrets/db_password`, and run `docker compose up -d`.

Things to know:

- A one-shot `prepare-volumes` container runs as root with only the `CHOWN` capability and no network before the other services start. It gives the top directory of each data location to the user of the service that uses it, and exits.
- The machine-learning container cannot download models. Start the stack once with `-f docker-compose.yml -f ml-egress.yml` and run the machine-learning jobs, or keep that file in the command.
- An existing upstream library is owned by root. Run `chown -R 1000:1000` on it once before switching.
- `cpus` cannot exceed the host's CPU count. Set a `LIMIT_*_CPUS` variable to `0` to remove that limit.

The README in `docker/hardened/` lists every setting and why it is there, and `docker/hardened/smoke-test.sh` checks all of them against a throwaway copy of the stack.

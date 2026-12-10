# Allamiro Photos security features

Allamiro Photos is an unofficial fork of Immich. It is not affiliated with or endorsed by FUTO or the Immich team. This page describes security features that exist only in the fork. They are not part of upstream Immich, and the Immich team does not support them.

Every feature on this page:

- is configured with environment variables only, named `ALLAMIRO_AUDIT_*` or `ALLAMIRO_SECURITY_*`, on the `immich-server` container. There are no settings in the web app.
- is off by default, so an install that sets none of these variables behaves like upstream.
- changes nothing in the database. A `vX.Y.Z-fork.N` release keeps the database schema of upstream `vX.Y.Z`.

The server checks every variable at startup. If one is invalid, the server does not start and the log names the variable and the problem.

## Audit trail

The audit trail writes one JSON object per line for every security-relevant action: logins, logouts, API keys, sessions, user and role changes, password resets, system settings changes, shared links, album sharing, Move to album, deletes, downloads and library scans. The events go to standard output, to a file, or both, and can be forwarded to a SIEM over syslog or a signed webhook. Every event is part of a hash chain, so a changed, deleted or reordered line can be detected with the verify script.

Writing the audit trail never blocks or fails a request. Events are queued in memory and written in the background. If an output is too slow or unavailable, its queue fills up and further events for that output are dropped and counted (see [Queue and dropped events](#queue-and-dropped-events)).

### Turning it on

Add the variables to the `.env` file next to `docker-compose.yml`, or to the `environment` of `immich-server`, and put the file on a volume so that it survives a container update:

```yaml
immich-server:
  environment:
    ALLAMIRO_AUDIT_ENABLED: 'true'
    ALLAMIRO_AUDIT_FILE: /audit/audit.log
  volumes:
    - ${UPLOAD_LOCATION}:/data
    - ./audit:/audit
```

The file is created with mode `0600` and its folder with mode `0750`. Events are also written to standard output, so they appear in `docker logs immich_server`, unless `ALLAMIRO_AUDIT_STDOUT` is `false`.

### Environment variables

| Variable                                        | Default                  | Meaning                                                                                                                                                                                 |
| ----------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALLAMIRO_AUDIT_ENABLED`                        | `false`                  | Turns the audit trail on. The other `ALLAMIRO_AUDIT_*` variables are still checked at startup, but have no effect while this is `false`.                                                |
| `ALLAMIRO_AUDIT_STDOUT`                         | `true`                   | Writes every event to standard output, one JSON line each.                                                                                                                              |
| `ALLAMIRO_AUDIT_FILE`                           | (none)                   | Absolute path of a file that events are appended to. Off when unset.                                                                                                                    |
| `ALLAMIRO_AUDIT_QUEUE_SIZE`                     | `10000`                  | Number of events each output may hold in memory before new events for that output are dropped. 1 to 1,000,000.                                                                          |
| `ALLAMIRO_AUDIT_MAX_TARGETS`                    | `200`                    | Largest number of target ids in one event. Bulk actions on more items list the first ones and add `targetCount` and `targetsTruncated` to `details`. 1 to 10,000.                       |
| `ALLAMIRO_AUDIT_API_KEY_SUCCESS_WINDOW_SECONDS` | `900`                    | A request authenticated with an API key is recorded as `auth.api_key` at most once per key in this window. `0` records every request. Failed API key authentication is always recorded. |
| `ALLAMIRO_AUDIT_SYSLOG_HOST`                    | (none)                   | Host name or IP address of a syslog receiver. Syslog forwarding is off when unset.                                                                                                      |
| `ALLAMIRO_AUDIT_SYSLOG_PORT`                    | `514`, or `6514` for TLS | Port of the syslog receiver.                                                                                                                                                            |
| `ALLAMIRO_AUDIT_SYSLOG_PROTOCOL`                | `udp`                    | `udp`, `tcp` or `tls`. TCP and TLS use octet-counting framing (RFC 6587).                                                                                                               |
| `ALLAMIRO_AUDIT_SYSLOG_FACILITY`                | `authpriv`               | Syslog facility name: `kern`, `user`, `mail`, `daemon`, `auth`, `syslog`, `lpr`, `news`, `uucp`, `cron`, `authpriv`, `ftp`, `local0` to `local7`.                                       |
| `ALLAMIRO_AUDIT_SYSLOG_APP_NAME`                | `allamiro-photos`        | APP-NAME field of the syslog header.                                                                                                                                                    |
| `ALLAMIRO_AUDIT_SYSLOG_HOSTNAME`                | container host name      | HOSTNAME field of the syslog header.                                                                                                                                                    |
| `ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE`             | system CAs               | PEM file of the CA that signed the receiver's certificate. Only with `tls`.                                                                                                             |
| `ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE`           | (none)                   | PEM client certificate, for receivers that require one. Needs `ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE`. Only with `tls`.                                                                    |
| `ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE`            | (none)                   | PEM private key of the client certificate. Only with `tls`.                                                                                                                             |
| `ALLAMIRO_AUDIT_SYSLOG_TLS_SERVERNAME`          | the host name            | Name sent with SNI and checked against the receiver's certificate. Set it when `ALLAMIRO_AUDIT_SYSLOG_HOST` is an IP address. Only with `tls`.                                          |
| `ALLAMIRO_AUDIT_WEBHOOK_URL`                    | (none)                   | `http` or `https` URL that receives batches of events by `POST`. Off when unset.                                                                                                        |
| `ALLAMIRO_AUDIT_WEBHOOK_SECRET`                 | (none)                   | Secret for the HMAC-SHA256 signature, at least 32 characters. Required with `ALLAMIRO_AUDIT_WEBHOOK_URL`.                                                                               |
| `ALLAMIRO_AUDIT_WEBHOOK_TIMEOUT_MS`             | `5000`                   | Timeout of one webhook request. 100 to 120,000.                                                                                                                                         |
| `ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES`            | `3`                      | Retries of a failed batch before it is dropped. 0 to 10.                                                                                                                                |
| `ALLAMIRO_AUDIT_WEBHOOK_BATCH_SIZE`             | `50`                     | Largest number of events in one webhook request. 1 to 1000.                                                                                                                             |

The server always verifies the syslog receiver's TLS certificate; there is no option to turn that off.

### Which processes write events

The API worker writes the events of HTTP requests. The `immich-admin` command writes its own events, for example `reset-admin-password`. Each process has its own hash chain, so a file written by several processes, or by several server instances, holds several interleaved chains. The microservices worker does not write events.

### Event schema

| Field       | Type           | Meaning                                                                                                                                                                                                                           |
| ----------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `timestamp` | string         | Time of the event, ISO 8601 in UTC.                                                                                                                                                                                               |
| `id`        | string         | Random UUID of the event.                                                                                                                                                                                                         |
| `host`      | string         | Host name of the container that wrote the event.                                                                                                                                                                                  |
| `action`    | string         | What happened, see [Actions](#actions).                                                                                                                                                                                           |
| `outcome`   | string         | `success`, `failure` (wrong credentials, invalid input, errors) or `denied` (authenticated but not allowed).                                                                                                                      |
| `reason`    | string or null | Short reason for a failure, for example `unauthorized`, `forbidden`, `bad_request`, `not_found`, `server_error` or `client_aborted`.                                                                                              |
| `actor`     | object         | Who did it: `userId`, `email`, `apiKeyId`, `sessionId`, `sharedLinkId`. Unknown fields are `null`. For a failed login, `email` is the email that was tried.                                                                       |
| `sourceIp`  | string or null | Client address as Express reports it. It honours `IMMICH_TRUSTED_PROXIES`: `X-Forwarded-For` is used only when the request came through a trusted proxy.                                                                          |
| `userAgent` | string or null | The `User-Agent` header.                                                                                                                                                                                                          |
| `requestId` | string or null | The correlation id of the request, the same value as the `X-Correlation-ID` response header. A client may choose it by sending that header, so use it to correlate, not as proof.                                                 |
| `targets`   | array          | What was acted on, as `{ "type": ..., "id": ... }`. Types: `album`, `api_key`, `asset`, `asset_file`, `library`, `passkey`, `session`, `shared_link`, `system_config`, `user`.                                                    |
| `details`   | object         | Extra facts that are not secret, for example the changed setting keys or the number of moved assets. Events of HTTP requests include `request` with `method`, `route` (the route pattern, without the query string) and `status`. |
| `chain`     | string         | Random id of the hash chain of the process that wrote the event.                                                                                                                                                                  |
| `seq`       | number         | Position in the chain, starting at 1.                                                                                                                                                                                             |
| `prevHash`  | string         | `hash` of the previous event in the chain, or 64 zeros for the first one.                                                                                                                                                         |
| `hash`      | string         | SHA-256, in hex, of the event without `hash`, serialised as JSON with the keys of every object sorted.                                                                                                                            |

The audit trail never records passwords, PIN codes, session tokens, API key secrets, cookies, shared link keys, slugs or passwords, OAuth codes, or the values of system settings. A settings change records only the paths of the keys that changed. Any `details` key whose name looks like a secret (`password`, `token`, `secret`, `pinCode`, `key`, `cookie`, and similar) is replaced with `[REDACTED]`. Email addresses are recorded, so treat the audit trail as personal data and keep it only as long as you need it.

Example, a Move to album:

```json
{
  "timestamp": "2026-12-10T14:03:21.512Z",
  "id": "4f1c2b9e-8a57-4c77-9a7f-8d2f8d0c4b11",
  "host": "immich_server",
  "action": "album.move_assets",
  "outcome": "success",
  "reason": null,
  "actor": {
    "userId": "0f6f5a5e-6f1e-4d8b-9a59-2d9f5f0b3c11",
    "email": "alice@example.com",
    "apiKeyId": null,
    "sessionId": "8e2b4d1f-7c3a-4f62-a8d9-6b1e0c5f7a22",
    "sharedLinkId": null
  },
  "sourceIp": "192.0.2.10",
  "userAgent": "Mozilla/5.0",
  "requestId": "9b0e6a2c-3f1d-4e8a-b7c5-1d2e3f4a5b6c",
  "targets": [
    { "type": "album", "id": "1d7c0b6e-2a3f-4c5d-8e9f-0a1b2c3d4e5f" },
    { "type": "album", "id": "6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d" },
    { "type": "asset", "id": "c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f" }
  ],
  "details": {
    "sourceAlbumId": "1d7c0b6e-2a3f-4c5d-8e9f-0a1b2c3d4e5f",
    "targetAlbumId": "6a5b4c3d-2e1f-4a0b-9c8d-7e6f5a4b3c2d",
    "requested": 1,
    "moved": 1,
    "failed": 0,
    "request": { "method": "PUT", "route": "/albums/:id/assets/move", "status": 200 }
  },
  "chain": "2c9e7d1a-5b3f-4e6c-8a0d-9f1e2b3c4d5a",
  "seq": 42,
  "prevHash": "5d1e…",
  "hash": "a83f…"
}
```

### Actions

| Action                                                                 | Recorded for                                                                                                                                                             |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `audit.start`                                                          | The first event of every chain, when a process starts writing. `details.sinks` lists the outputs.                                                                        |
| `audit.events_dropped`                                                 | Events were dropped by a full or failing output since the last report. `details.dropped` counts them per output.                                                         |
| `auth.login`                                                           | Login with a password, OAuth, a passkey or an app login code (`details.method`: `password`, `oauth`, `passkey`, `app_code`), successful or not.                          |
| `auth.logout`                                                          | Logout.                                                                                                                                                                  |
| `auth.api_key`                                                         | Authentication with an API key. Failures always; successes once per key per `ALLAMIRO_AUDIT_API_KEY_SUCCESS_WINDOW_SECONDS`. `denied` when the key lacks the permission. |
| `auth.session_token`                                                   | A request with a session token or cookie that is invalid or expired, or that is not allowed.                                                                             |
| `auth.session_unlock`                                                  | Unlocking the locked folder with the PIN code or password.                                                                                                               |
| `auth.pin_code_change`                                                 | PIN code set up, changed or reset (`details.operation`), also when an admin resets it.                                                                                   |
| `auth.password_change`                                                 | A user changes their own password.                                                                                                                                       |
| `auth.admin_sign_up`                                                   | The first admin account is created.                                                                                                                                      |
| `auth.oauth_link`, `auth.oauth_unlink`, `auth.oauth_unlink_all`        | OAuth accounts linked or unlinked.                                                                                                                                       |
| `auth.passkey_register`, `auth.passkey_delete`                         | Passkeys added or removed.                                                                                                                                               |
| `auth.lockout`, `auth.unlock`                                          | An account or address locked or unlocked by login protection.                                                                                                            |
| `session.create`, `session.lock`                                       | Session created or locked.                                                                                                                                               |
| `session.revoke`, `session.revoke_all`                                 | One session or all other sessions logged out.                                                                                                                            |
| `session.expire`                                                       | A session ended by the session policy.                                                                                                                                   |
| `api_key.create`, `api_key.update`, `api_key.rotate`, `api_key.delete` | API key changes. `api_key.create` lists the name and permissions, never the secret.                                                                                      |
| `api_key.expire`, `api_key.reject_expired`                             | An API key expired, or an expired key was used.                                                                                                                          |
| `user.create`, `user.update`                                           | Users created or changed. `details.changedFields` names the fields.                                                                                                      |
| `user.trash`, `user.delete`, `user.restore`                            | A user moved to the trash, deleted with `force`, or restored.                                                                                                            |
| `user.admin_role_change`                                               | The admin flag of a user changed, with `details.isAdmin` and `details.previousIsAdmin`.                                                                                  |
| `user.password_reset`                                                  | An admin set a user's password, or `immich-admin reset-admin-password` ran (`details.source` is `cli`).                                                                  |
| `system_config.update`                                                 | System settings saved. `details.changedKeys` lists the changed key paths, never their values.                                                                            |
| `shared_link.create`, `shared_link.update`, `shared_link.delete`       | Shared link changes.                                                                                                                                                     |
| `shared_link.access`                                                   | A shared link opened, or its password entered (`details.method` is `password`); failures with an invalid or expired key.                                                 |
| `album.user_add`, `album.user_remove`, `album.user_role_change`        | Album sharing changes.                                                                                                                                                   |
| `album.move_assets`                                                    | Move to album (`PUT /albums/{id}/assets/move`).                                                                                                                          |
| `asset.trash`, `asset.delete`, `asset.restore`                         | Assets moved to the trash, deleted for good (with `force` or by emptying the trash), or restored.                                                                        |
| `download.archive`, `download.original`                                | A ZIP download or the download of an original file.                                                                                                                      |
| `library.scan`                                                         | An external library scan started.                                                                                                                                        |

Actions that need permission are also recorded when they are refused: `outcome` is `denied` for a missing permission and `failure` for invalid input.

### Forwarding to a SIEM

**Syslog.** Every event is sent as an RFC 5424 message: priority from the facility, severity `info` for successes and `warning` for failures and denials, the event's timestamp, the host name, the app name, the process id, the action as MSGID, no structured data, and the JSON event as the message. With `udp` each event is one datagram; large events (many targets) may exceed the datagram size, so prefer `tcp` or `tls`. Example for a TLS receiver with a client certificate:

```yaml
ALLAMIRO_AUDIT_SYSLOG_HOST: siem.example.org
ALLAMIRO_AUDIT_SYSLOG_PROTOCOL: tls
ALLAMIRO_AUDIT_SYSLOG_TLS_CA_FILE: /certs/siem-ca.pem
ALLAMIRO_AUDIT_SYSLOG_TLS_CERT_FILE: /certs/photos.pem
ALLAMIRO_AUDIT_SYSLOG_TLS_KEY_FILE: /certs/photos.key
```

A matching rsyslog receiver that stores the JSON part of each message:

```
module(load="imtcp" StreamDriver.Name="gtls" StreamDriver.Mode="1" StreamDriver.Authmode="x509/certvalid")
global(DefaultNetstreamDriverCAFile="/etc/rsyslog/ca.pem"
       DefaultNetstreamDriverCertFile="/etc/rsyslog/server.pem"
       DefaultNetstreamDriverKeyFile="/etc/rsyslog/server.key")
input(type="imtcp" port="6514" ruleset="allamiro")
template(name="json-only" type="string" string="%msg%\n")
ruleset(name="allamiro") {
  if $app-name == "allamiro-photos" then action(type="omfile" file="/var/log/allamiro-audit.log" template="json-only")
}
```

**Webhook.** Events are sent in batches as `POST` requests with the body `{"events":[...]}` and `Content-Type: application/json`. Two headers let the receiver check that the request is genuine and recent:

- `X-Allamiro-Timestamp`: the time of the request in Unix seconds.
- `X-Allamiro-Signature`: `sha256=` followed by the hex HMAC-SHA256 of `<timestamp>.<body>` with `ALLAMIRO_AUDIT_WEBHOOK_SECRET` as the key.

Compute the HMAC over the raw body bytes, compare it in constant time, and reject requests whose timestamp is more than a few minutes old. A Node.js example:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

const verify = (secret, timestamp, rawBody, signature) => {
  const expected = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
  const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;
  return (
    fresh && expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature))
  );
};
```

A response with status 2xx accepts the batch. A network error, a timeout, `408`, `429` or `5xx` is retried up to `ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES` times with exponential backoff (1 s, 2 s, 4 s, up to 30 s), signed again each time. Any other status drops the batch at once. Redirects are not followed.

### Verifying the hash chain

The image contains the verify script `allamiro-audit-verify`. It reads one or more files, or standard input, checks every chain, and prints one line per chain:

```bash
docker exec immich_server allamiro-audit-verify /audit/audit.log
```

```
ok     chain 2c9e7d1a-5b3f-4e6c-8a0d-9f1e2b3c4d5a: 1830 events, seq 1..1830
ok     chain 7a1b9c3d-0e2f-4a5b-8c6d-1e2f3a4b5c6d: 3 events, seq 1..3
OK: 2 chain(s) intact
```

- Pass rotated files oldest first: `allamiro-audit-verify /audit/audit.log.1 /audit/audit.log`.
- To check the events in `docker logs`, which also holds the server's other log lines, pipe them in and skip the other lines: `docker logs immich_server 2>/dev/null | docker exec -i immich_server allamiro-audit-verify --ignore-foreign-lines -`.
- `--json` prints the report as JSON.

The exit code is `0` when every chain is intact, `1` when a chain is broken or a line is not an audit event, and `2` when a file cannot be read. For each broken chain the script names the file and line of the first break and what is wrong: a changed event (the hash does not match), missing events (the sequence jumps), reordered or repeated events, events missing at the start of a chain, or an altered link (`prevHash` does not match).

The chain shows changes to the file; it is not proof on its own:

- Events deleted from the end of a chain cannot be detected, because nothing follows them.
- Someone who can write the file can rewrite a chain from the changed event onwards, with new hashes.
- A whole chain can be removed without trace.

Forward the events to a separate system, by syslog or webhook, so that a copy exists outside the server. Comparing the last `seq` and `hash` the SIEM received with the file shows truncation and rewriting.

### Queue and dropped events

Each output (standard output, the file, syslog, the webhook) has its own queue of `ALLAMIRO_AUDIT_QUEUE_SIZE` events, so a slow webhook does not hold up the file. An event that arrives when an output's queue is full is dropped for that output only and counted.

- The file and syslog outputs retry a failed write with backoff until it succeeds, keeping events in the queue meanwhile; the queue limit still applies. Standard output does not retry. The webhook retries a batch `ALLAMIRO_AUDIT_WEBHOOK_MAX_RETRIES` times.
- Write errors are logged at most once a minute per output, with the number of errors suppressed in between.
- Once a minute, and when a process shuts down in an orderly way, the server checks for dropped events. If there were any, it logs a warning with the count per output, adds them to the counter metric `allamiro_audit_dropped_events` (exported when `IMMICH_TELEMETRY_INCLUDE` includes `api`), and records an `audit.events_dropped` event.
- Dropped events leave a gap in the chain of the output that dropped them, so the verify script reports that chain as broken at the gap. The `audit.events_dropped` event after the gap says how many were dropped.
- When a process shuts down in an orderly way, for example when `immich-admin` finishes or the server restarts itself, it waits up to 5 seconds for the queues to empty. Events still queued when the container is killed are lost; a queue normally empties within milliseconds.

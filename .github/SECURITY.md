# Security policy

Allamiro Photos is an unofficial fork of Immich. It adds Move to album and its own branding to Immich's code. It is not affiliated with FUTO or the Immich team.

## Supported versions

| Version                                                         | Supported                        |
| --------------------------------------------------------------- | -------------------------------- |
| Newest `vX.Y.Z-fork.N` release on the stable line (`fork/v3.4`) | Yes                              |
| `edge` image built from `main`                                  | Yes, best effort                 |
| Older fork releases                                             | No, update to the newest release |

## Reporting a vulnerability

Report privately through this repository's **Security** tab: choose **Report a vulnerability**. Do not open a public issue or discussion for a vulnerability.

Please include:

- the fork version or image tag (shown in the About dialog),
- what an attacker can do and what they need (for example an account, a shared link, or network access),
- steps or a request that reproduces it.

This is a personal project maintained in spare time. You can expect an acknowledgement within a week. Fixed releases are announced in the release notes.

## Vulnerabilities in upstream Immich code

Most of this fork's code is upstream Immich. If the problem also exists in the official Immich release, report it to the Immich project through the Security tab of the `immich-app/immich` repository, so that every Immich user gets the fix. The fork picks up upstream fixes through its regular sync and backports them to the stable line.

Problems in the fork's own changes (Move to album, the fork's branding, the fork's workflows and images) belong here.

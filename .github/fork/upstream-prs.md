# Upstream pull requests carried by this fork

These pull requests from `immich-app/immich` are still open upstream. Each was reviewed for the fork before it was carried. Each one is merged into this fork as a real merge commit of the pull request head (`refs/pull/<number>/head`), so the original commits and authors are kept. When upstream later merges the same change, git sees identical content and the scheduled upstream merge stays clean.

| PR                                                        | Title                                                                      | Head SHA merged                            | Merged into fork | Fork fix                                                                                                                    |
| --------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [#33190](https://github.com/immich-app/immich/pull/33190) | fix(web): remove accidental raw json tooltip on large file cards           | `a517f064c39ac4f4f4fc2fb88ab7ccb4c8358c08` | 2026-11-14       |                                                                                                                             |
| [#33142](https://github.com/immich-app/immich/pull/33142) | chore: update flutter timezone dep                                         | `71f7acac62def08206be9b05995af04b36638eab` | 2026-11-14       |                                                                                                                             |
| `upstream PR 33505`                                       | fix(server): check for asset presence in external library watcher          | `d971e9332405322058b404e218844b7064384458` | 2026-12-10       | `27cceebd4` queues the post-sync jobs instead of the removed `LibrarySyncAssets` job                                        |
| `upstream PR 33744`                                       | fix(web): clarify external domain setting expects a URL                    | `8badcb6b0e5a12c61cb1a6b53e5a10924c78c7b2` | 2026-12-10       | `d6453a0ab` mentions that credentials are kept                                                                              |
| `upstream PR 34009`                                       | fix(server): limit webp full-size images to 16383 px                       | `ce5afb189e3f465771df43ba17e5f825e0f8ba4f` | 2026-12-10       |                                                                                                                             |
| `upstream PR 33814`                                       | Fix/sidecar discover skip extraction                                       | `5596b9b31fb6b90cfcbffa5c0e268055bf5bb340` | 2026-12-10       |                                                                                                                             |
| `upstream PR 33816`                                       | fix(mobile): start local sync on resume before server calls                | `80e073cb913c437301a7052e384ff6d7a4e97f72` | 2026-12-10       | `b5b76ad6a` runs a local sync that was skipped while the app was inactive                                                   |
| `upstream PR 34010`                                       | fix(server): keep a property locked when it changes during a sidecar write | `36d67e856950127b51b06078e0fd214f4526a360` | 2026-12-10       |                                                                                                                             |
| `upstream PR 31105`                                       | fix(web): clear the hovered asset when the pointer leaves a thumbnail      | `1eae141847568995f532805c459e6fe5478ecd88` | 2026-12-10       |                                                                                                                             |
| `upstream PR 27965`                                       | fix(web): preserve face bounding boxes during face reassignment            | `a977e560900e5e9c825039dc9db8c2339db73297` | 2026-12-10       | `d2ae4167a` clears the highlight when Escape closes the face picker; `885b9677e` keeps it when another face card gets focus |
| `upstream PR 30212`                                       | fix(mobile): correct circular scroll thumb in RTL                          | `74d00d06c500d91f6e5bc330019d6119b28dc689` | 2026-12-10       |                                                                                                                             |
| `upstream PR 33908`                                       | fix(web): center partial panorama on the center of content                 | `2b9061481a7a1e8cd86f936d2cd88548f3c0c1c0` | 2026-12-10       | `9b0d8ab6a` treats a null XMP initial view as missing                                                                       |
| `upstream PR 30757`                                       | fix(server): hide database password from backup process arguments          | `7064c27a4c65940cc97e14e88b60658ded602b01` | 2026-12-10       | `6f1b35530` hides a socket URL password; `a7a265121`, `ef748a28b` pass the query password as libpq reads it                 |

## Adding a pull request

```sh
git fetch upstream pull/<number>/head:refs/remotes/upstream-pr/<number>
git merge --no-ff upstream-pr/<number> -m "merge: upstream PR <number> <title>"
```

Add a row with the head SHA that was merged. Write its PR column as `upstream PR <number>` in inline code, without a link; only the rows that were here before keep their links. Write the number without `#` in the commit message so it does not link to an issue. When the pull request needs a change before the fork can use it, add that change as a separate fork commit on top of the merge, with a test, and name the commit in the Fork fix column.

## Dropping an entry

Once upstream has merged a pull request into its `main` and that upstream commit has been merged into this fork, remove the row. If upstream merged a later version of the pull request (new commits after the SHA listed here), check the upstream merge for conflicts with the carried version before removing the row.

If upstream closes a pull request without merging it, decide whether to keep the change. To remove it from the fork, revert its merge commit with `git revert -m 1 <merge commit>` and remove the row.

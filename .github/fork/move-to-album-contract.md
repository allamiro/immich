# Move to album: behaviour contract

Move to album is this fork's own feature: it moves selected assets from one album to another in a single server request. Upstream does not have it. When an upstream change touches the code below, keep every rule in this file and adapt the feature to upstream's new code instead of restoring the old code.

## Behaviour

| Aspect               | Rule                                                                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Action name          | "Move to album". Never "Transfer", "Relocate" or "Move to…".                                                                                                                                             |
| Picker title         | "Move to album", reusing the existing album picker, not a new design                                                                                                                                     |
| Picker selection     | Single album only. No multi-select in move mode                                                                                                                                                          |
| New album            | Allowed from the picker, same as Add to album                                                                                                                                                            |
| Source album         | Excluded from the picker list                                                                                                                                                                            |
| Icon                 | `mdiTransferRight` on web. On mobile the closest Material equivalent, one icon everywhere                                                                                                                |
| Menu placement       | Next to "Remove from album" in the selection menu, shown only when the user owns the album or all selected assets                                                                                        |
| Success copy         | "Moved {count} asset(s) to the album". Web adds a "View album" action; the mobile toast has no action                                                                                                    |
| Partial failure copy | "Could not move {count} asset(s) to the album" (key `assets_cannot_be_moved_to_album_count`; `assets_cannot_be_removed_from_album_count` is gone)                                                        |
| Count shown          | The number the server reports as moved (`success: true`), never the number requested                                                                                                                     |
| Duplicates           | An asset already in the destination counts as moved if it leaves the source; the server reports it as plain success                                                                                      |
| How it moves         | One call to the server move endpoint. Adding to the target and removing from the source happen in one database transaction                                                                               |
| Failure safety       | A failed move transaction moves nothing and the client shows one error toast; the server steps after the commit are best effort (see Server). A per-asset failure leaves that asset exactly where it was |
| After success        | Clear the selection, update the visible album, keep the user in the source album                                                                                                                         |

## Server (`server/`)

- Endpoint `PUT /albums/:id/assets/move` in `AlbumMoveController` (`src/controllers/album-move.controller.ts`), operation id `moveAssetsToAlbum`, body `AlbumMoveAssetsDto` with `targetAlbumId` and `assetIds` in `src/dtos/album-move.dto.ts`. The controller and service are registered in `src/controllers/index.ts` and `src/services/index.ts`.
- Logic in `AlbumMoveService.moveAssets` (`src/services/album-move.service.ts`); one transaction in `AlbumRepository.moveAssetIds` (`src/repositories/album.repository.ts`). `src/controllers/album.controller.ts`, `src/services/album.service.ts` and `src/dtos/album.dto.ts` hold no move code.
- The same access checks as `addAssets` and `removeAssets`, for both albums.
- Only the membership change is atomic. The steps after `moveAssetIds` commits (target album `updatedAt` and thumbnail, `updateThumbnails` for the source, `AlbumUpdate` events, resource updates) run outside the transaction, as in `addAssets` and `removeAssets`: if one of them throws, the request returns an error although the assets moved, and clients show the move after the next reload or sync.
- Returns per-asset results in the `BulkIdResponseDto` shape.
- Emits `AlbumUpdate` with `{ id, userIds, recipientIds }`: for the target album when it gained an asset (recipients are the other members), and for the source album whenever something moved (no recipients).
- Next to each `AlbumUpdate` it calls `this.resourceRepository.send({ userIds, changed: [Resource.album({ id })] })`, once for the target album's users when the target gained an asset and once for the source album's users, like `addAssets` and `removeAssets`.
- ESM imports with a `.js` suffix. After a controller or DTO change, `mise //:open-api` regenerates the spec and the clients; generated files are never edited by hand.
- Tests: `src/services/album-move.service.spec.ts`, `src/controllers/album-move.controller.spec.ts`, `test/medium/specs/services/album-move.service.spec.ts`, `e2e/src/specs/server/api/album-move.e2e-spec.ts`.

## Web (`web/`)

- The request, the toasts and the `AlbumRemoveAssets` event live in `moveAssetsToAlbumMutation` and `notifyMoveToAlbum` in `src/lib/queries/album-move.query.ts`. `src/lib/queries/album.query.ts` and `src/lib/services/album.service.ts` hold no move code.
- The menu entry is the `ActionItem` from `getMoveToAlbumAction` (`src/lib/services/album-move.service.ts`), used as `MoveToAlbum` in `getAssetBulkActions` (`src/lib/services/asset.service.ts`) next to `RemoveFromAlbum` with the same condition. The album page renders it with `<ActionMenuItem action={Actions.MoveToAlbum} />`.
- `src/lib/modals/AssetMoveToAlbumModal.svelte` wraps `AlbumPickerModal` (props `title`, `excludedAlbumIds`, `multiple`; `multiple` defaults to `true` so Add to album is unchanged) and resolves with `true` when at least one asset moved; the action then clears the selection.
- Imports use the `#lib/*` alias with a `.ts` extension.
- Tests: `src/lib/queries/album-move.query.spec.ts`.

## Mobile (`mobile/`)

- `lib/presentation/actions/move_to_album.action.dart` (`MoveToAlbumAction`, an `AssetActionBuilder`), shown in `lib/presentation/widgets/bottom_sheet/remote_album_bottom_sheet.widget.dart`.
- `lib/repositories/album_api_repository.dart`, `lib/domain/services/remote_album.service.dart`, `lib/infrastructure/repositories/remote_album.repository.dart`, `lib/providers/infrastructure/remote_album.provider.dart`.
- `lib/presentation/widgets/album/album_selector.widget.dart` takes `excludedAlbumIds` and shows `MoveToAlbumHeader`; the existing album selection sheet is reused.
- Strings come from `i18n/en.json` and are read with `context.t.<key>`.
- The Dart client is generated into `mobile/generated/openapi/` and is not committed.
- Tests: `test/medium/repositories/remote_album_repository_move_test.dart`, `test/unit/services/remote_album_service_move_test.dart`, `test/providers/infrastructure/remote_album_provider_move_test.dart`, `test/unit/repositories/album_api_repository_move_test.dart`, `test/unit/presentation/actions/move_to_album_action_test.dart` and every test that mentions `moveAssets` or `MoveToAlbum`.

## Strings

- Keys live in `i18n/en.json`; web and mobile share the key names. Translations in the other `i18n/*.json` files are optional: a locale without a key shows the English text (currently bi, br, cv, kab, kmr, kxm, lb, lmo, mfa, mi, pa, si and swg have none of the move keys).
- `move_to_album`, `assets_moved_to_album_count`, `assets_cannot_be_moved_to_album_count` and the related keys stay; files are key-sorted as `mise //:i18n:format-fix` writes them.

## Repository rules that apply to every change

- No code comments.
- Generated files are regenerated, never edited: `open-api/immich-openapi-specs.json`, `packages/sdk/src/fetch-client.ts`, `server/src/queries/*.sql`, `mobile/generated/openapi/`, lockfiles.
- `.github/workflows` and `.github/fork` always keep the fork's version.

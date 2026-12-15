import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import AssetMoveDuplicatesModal from '#lib/modals/AssetMoveDuplicatesModal.svelte';
import {
  getAssetIdsAlreadyInAlbum,
  moveAssetsToAlbumMutation,
  moveTimelineAssetsToAlbumMutation,
} from '#lib/queries/album-move.query.ts';
import { executeMutation } from '#lib/queries/client.ts';
import { isAlbumOwner } from '#lib/services/album.service.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import { AssetVisibility, type AlbumResponseDto, type AssetResponseDto } from '@immich/sdk';
import { modalManager, toastManager, type ActionItem } from '@immich/ui';
import { mdiTransferRight } from '@mdi/js';
import type { MessageFormatter } from 'svelte-i18n';
import { page } from '$app/state';
import type { RouteId } from '$app/types';

type MoveDuplicatesChoice = 'all' | 'skip';

const findAssetsAlreadyInAlbum = async (
  $t: MessageFormatter,
  sourceAlbum: AlbumResponseDto,
  targetAlbum: AlbumResponseDto,
  assetIds: string[],
) => {
  try {
    const inBothAlbums = await getAssetIdsAlreadyInAlbum(sourceAlbum.id, targetAlbum.id, assetIds);
    return assetIds.filter((id) => inBothAlbums.has(id));
  } catch (error) {
    handleError(error, $t('errors.error_moving_assets_to_album'));
  }
};

const confirmMoveSelection = async ($t: MessageFormatter, sourceAlbum: AlbumResponseDto, assetIds: string[]) => {
  const count = assetIds.length;
  const values = { count, album: sourceAlbum.albumName, albumCount: sourceAlbum.assetCount };
  if (count > sourceAlbum.assetCount) {
    toastManager.warning({
      title: $t('move_to_album_selection_too_large_title'),
      description: $t('move_to_album_selection_too_large_description', { values }),
    });
    return false;
  }

  if (count < 2 || count < sourceAlbum.assetCount) {
    return true;
  }

  return modalManager.showDialog({
    title: $t('move_to_album_whole_album_title', { values }),
    prompt: $t('move_to_album_whole_album_description', { values }),
    confirmText: $t('move_to_album_whole_album_confirm', { values }),
  });
};

export const moveAssetsToAlbum = async (
  $t: MessageFormatter,
  sourceAlbum: AlbumResponseDto,
  assetIds: string[],
): Promise<boolean> => {
  if (!(await confirmMoveSelection($t, sourceAlbum, assetIds))) {
    return false;
  }

  const albums = (await modalManager.show(AlbumPickerModal, {
    title: $t('move_to_album'),
    excludedAlbumIds: [sourceAlbum.id],
    multiple: false,
  })) as AlbumResponseDto[] | undefined;
  const targetAlbum = albums?.[0];
  if (!targetAlbum) {
    return false;
  }

  const duplicateIds = await findAssetsAlreadyInAlbum($t, sourceAlbum, targetAlbum, assetIds);
  if (!duplicateIds) {
    return false;
  }

  const choice =
    duplicateIds.length === 0
      ? 'all'
      : ((await modalManager.show(AssetMoveDuplicatesModal, {
          albumName: targetAlbum.albumName,
          duplicateCount: duplicateIds.length,
          totalCount: assetIds.length,
        })) as MoveDuplicatesChoice | undefined);
  if (!choice) {
    return false;
  }

  const duplicates = new Set(duplicateIds);
  const idsToMove = choice === 'skip' ? assetIds.filter((id) => !duplicates.has(id)) : assetIds;
  const results = await executeMutation(
    () =>
      moveAssetsToAlbumMutation({
        skippedCount: assetIds.length - idsToMove.length,
        alreadyInAlbum: { ids: duplicateIds, name: targetAlbum.albumName },
      }),
    [{ id: sourceAlbum.id, albumMoveAssetsDto: { targetAlbumId: targetAlbum.id, assetIds: idsToMove } }],
  );
  return results?.some(({ success }) => success) ?? false;
};

export const getMoveToAlbumAction = ($t: MessageFormatter, album?: AlbumResponseDto): ActionItem => {
  const assetIds = assetMultiSelectManager.assets.map((asset) => asset.id);
  const ownsAlbum = !!album && isAlbumOwner(album);

  return {
    title: $t('move_to_album'),
    icon: mdiTransferRight,
    $if: () => !!album && (ownsAlbum || assetMultiSelectManager.isAllUserOwned),
    onAction: async () => {
      if (await moveAssetsToAlbum($t, album!, assetIds)) {
        assetMultiSelectManager.clear();
      }
    },
  };
};

export const moveTimelineAssetsToAlbum = async ($t: MessageFormatter, assetIds: string[]): Promise<boolean> => {
  const albums = (await modalManager.show(AlbumPickerModal, { title: $t('move_to_album'), multiple: false })) as
    AlbumResponseDto[] | undefined;
  const album = albums?.[0];
  if (!album) {
    return false;
  }

  const results = await executeMutation(
    () => moveTimelineAssetsToAlbumMutation(album.albumName),
    [{ id: album.id, albumMoveFromTimelineDto: { assetIds } }],
  );
  return results?.some(({ success }) => success) ?? false;
};

export const getTimelineMoveToAlbumAction = ($t: MessageFormatter): ActionItem => ({
  title: $t('move_to_album'),
  icon: mdiTransferRight,
  $if: () => assetMultiSelectManager.isAllUserOwned,
  onAction: async () => {
    const assetIds = assetMultiSelectManager.assets.map((asset) => asset.id);
    if (await moveTimelineAssetsToAlbum($t, assetIds)) {
      assetMultiSelectManager.clear();
    }
  },
});

const photosRouteId: RouteId = '/(user)/photos/[[assetId=id]]';

export const getViewerMoveToAlbumAction = (
  $t: MessageFormatter,
  asset: AssetResponseDto,
  album?: AlbumResponseDto,
  getShownAsset: () => AssetResponseDto = () => asset,
): ActionItem => {
  const ownsAsset = authManager.authenticated && authManager.user.id === asset.ownerId;
  const canMoveFromAlbum = () => !!album && authManager.authenticated && (isAlbumOwner(album) || ownsAsset);
  const canMoveFromPhotos = () =>
    ownsAsset && page.route.id === photosRouteId && asset.visibility === AssetVisibility.Timeline && !asset.isTrashed;

  return {
    title: $t('move_to_album'),
    icon: mdiTransferRight,
    $if: () => canMoveFromAlbum() || canMoveFromPhotos(),
    onAction: async () => {
      if (album) {
        await moveAssetsToAlbum($t, album, [asset.id]);
        return;
      }

      const hasMoved = await moveTimelineAssetsToAlbum($t, [asset.id]);
      if (hasMoved && getShownAsset().id === asset.id) {
        assetViewerManager.emit('AssetLeave', { asset, reason: 'archive' });
      }
    },
  };
};

import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { invalidateAlbum, invalidateAlbums } from '#lib/queries/album.query.ts';
import { asMutation } from '#lib/queries/client.ts';
import { Route } from '#lib/route.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { moveAssetsToAlbum, searchAssets } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import type { MessageFormatter } from 'svelte-i18n';
import { goto } from '$app/navigation';

const onAlbumAssetsChange = (ids: string[]) =>
  Promise.all([...ids.map((id) => invalidateAlbum(id)), invalidateAlbums()]);

const searchPageSize = 1000;

export const getAssetIdsAlreadyInAlbum = async (sourceAlbumId: string, targetAlbumId: string, assetIds: string[]) => {
  const found = new Set<string>();
  for (let start = 0; start < assetIds.length; start += searchPageSize) {
    const ids = assetIds.slice(start, start + searchPageSize);
    const { assets } = await searchAssets({
      metadataSearchDto: {
        filter: { albumIds: { all: [sourceAlbumId, targetAlbumId] }, or: ids.map((id) => ({ id: { eq: id } })) },
        size: searchPageSize,
      },
    });
    for (const { id } of assets.items) {
      found.add(id);
    }
  }
  return found;
};

export type MoveNotice = { skippedCount?: number; alreadyInAlbum?: { ids: string[]; name: string } };

type MoveCounts = { addedCount: number; removedCount: number; notMovedCount: number; skippedCount: number };

const getMovedToast = (
  $t: MessageFormatter,
  { addedCount, removedCount, skippedCount }: MoveCounts,
  album: string | undefined,
) => {
  const removed = $t('assets_removed_already_in_album_count', { values: { count: removedCount, album } });
  if (addedCount === 0) {
    return { description: removed };
  }

  if (removedCount > 0) {
    return { title: $t('assets_moved_to_album_count', { values: { count: addedCount } }), description: removed };
  }

  if (skippedCount > 0) {
    return {
      description: $t('assets_moved_to_album_skipped_count', { values: { moved: addedCount, skipped: skippedCount } }),
    };
  }

  return { description: $t('assets_moved_to_album_count', { values: { count: addedCount } }) };
};

const notifyMoveToAlbum = (
  $t: MessageFormatter,
  targetAlbumId: string,
  counts: MoveCounts,
  album: string | undefined,
) => {
  const { addedCount, removedCount, notMovedCount, skippedCount } = counts;
  const movedCount = addedCount + removedCount;
  if (movedCount > 0) {
    toastManager.primary(
      {
        ...getMovedToast($t, counts, album),
        button: { label: $t('view_album'), onclick: () => goto(Route.viewAlbum({ id: targetAlbumId })) },
      },
      { timeout: 5000 },
    );
  }

  if (notMovedCount === 0) {
    return;
  }

  const notMoved = $t('assets_cannot_be_moved_to_album_count', { values: { count: notMovedCount } });
  if (movedCount === 0 && skippedCount > 0) {
    toastManager.warning({
      title: notMoved,
      description: $t('assets_skipped_already_in_album_count', { values: { count: skippedCount } }),
    });
    return;
  }

  toastManager.warning(notMoved);
};

export const moveAssetsToAlbumMutation = ({ skippedCount = 0, alreadyInAlbum }: MoveNotice = {}) =>
  asMutation(moveAssetsToAlbum, {
    onSuccess: async (results, [{ id, albumMoveAssetsDto }]) => {
      const { targetAlbumId, assetIds } = albumMoveAssetsDto;
      const movedIds = results.filter(({ success }) => success).map(({ id }) => id);
      if (movedIds.length > 0) {
        eventManager.emit('AlbumRemoveAssets', { assetIds: movedIds, albumIds: [id] });
      }

      const alreadyInAlbumIds = new Set(alreadyInAlbum?.ids);
      const removedCount = movedIds.filter((assetId) => alreadyInAlbumIds.has(assetId)).length;
      notifyMoveToAlbum(
        await getFormatter(),
        targetAlbumId,
        {
          addedCount: movedIds.length - removedCount,
          removedCount,
          notMovedCount: assetIds.length - movedIds.length,
          skippedCount,
        },
        alreadyInAlbum?.name,
      );
      await onAlbumAssetsChange([id, targetAlbumId]);
    },
    meta: { error: { toast: 'errors.error_moving_assets_to_album' } },
  });

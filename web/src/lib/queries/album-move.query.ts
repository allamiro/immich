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

export const getAssetIdsInAllAlbums = async (albumIds: string[]) => {
  const assetIds = new Set<string>();
  let page: number | null = 1;
  while (page) {
    const { assets } = await searchAssets({ metadataSearchDto: { albumIds, page, size: searchPageSize } });
    for (const { id } of assets.items) {
      assetIds.add(id);
    }
    page = assets.nextPage ? Number(assets.nextPage) : null;
  }
  return assetIds;
};

export type MoveNotice = { skippedCount?: number; alreadyInAlbumName?: string };

const getMovedMessage = (
  $t: MessageFormatter,
  movedCount: number,
  { skippedCount, alreadyInAlbumName }: MoveNotice,
) => {
  if (alreadyInAlbumName !== undefined) {
    return $t('assets_removed_already_in_album_count', { values: { count: movedCount, album: alreadyInAlbumName } });
  }

  if (skippedCount) {
    return $t('assets_moved_to_album_skipped_count', { values: { moved: movedCount, skipped: skippedCount } });
  }

  return $t('assets_moved_to_album_count', { values: { count: movedCount } });
};

const notifyMoveToAlbum = (
  $t: MessageFormatter,
  targetAlbumId: string,
  { movedCount, notMovedCount }: { movedCount: number; notMovedCount: number },
  notice: MoveNotice,
) => {
  if (movedCount > 0) {
    toastManager.primary(
      {
        description: getMovedMessage($t, movedCount, notice),
        button: { label: $t('view_album'), onclick: () => goto(Route.viewAlbum({ id: targetAlbumId })) },
      },
      { timeout: 5000 },
    );
  }

  if (notMovedCount > 0) {
    toastManager.warning($t('assets_cannot_be_moved_to_album_count', { values: { count: notMovedCount } }));
  }
};

export const moveAssetsToAlbumMutation = (notice: MoveNotice = {}) =>
  asMutation(moveAssetsToAlbum, {
    onSuccess: async (results, [{ id, albumMoveAssetsDto }]) => {
      const { targetAlbumId, assetIds } = albumMoveAssetsDto;
      const movedIds = results.filter(({ success }) => success).map(({ id }) => id);
      if (movedIds.length > 0) {
        eventManager.emit('AlbumRemoveAssets', { assetIds: movedIds, albumIds: [id] });
      }

      notifyMoveToAlbum(
        await getFormatter(),
        targetAlbumId,
        {
          movedCount: movedIds.length,
          notMovedCount: assetIds.length - movedIds.length,
        },
        notice,
      );
      await onAlbumAssetsChange([id, targetAlbumId]);
    },
    meta: { error: { toast: 'errors.error_moving_assets_to_album' } },
  });

import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getAlbumInfoQuery, invalidateAlbum, invalidateAlbums } from '#lib/queries/album.query.ts';
import { asMutation, queryClient } from '#lib/queries/client.ts';
import { getAllSharedLinksQuery } from '#lib/queries/shared-link.query.ts';
import { Route } from '#lib/route.ts';
import { announceAlbumMove } from '#lib/utils/album-move-announcer.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import {
  deleteAlbumIfEmpty,
  isHttpError,
  moveAssetsToAlbum,
  moveTimelineAssetsToAlbum,
  searchAssets,
} from '@immich/sdk';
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

const albumAssetIdsPageSize = 1000;

export const getAlbumAssetIds = async (albumId: string) => {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const { assets } = await searchAssets({
      metadataSearchDto: { filter: { albumIds: { any: [albumId] } }, size: albumAssetIdsPageSize, cursor },
    });
    ids.push(...assets.items.map(({ id }) => id));
    cursor = assets.nextCursor ?? undefined;
  } while (cursor);
  return ids;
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

const notifyMoveFromTimeline = (
  $t: MessageFormatter,
  album: { id: string; name: string },
  movedCount: number,
  notMovedCount: number,
) => {
  const albumName = album.name || $t('unnamed_album');
  const messages: string[] = [];

  if (movedCount > 0) {
    const description = $t('assets_moved_to_album_archived_count', { values: { count: movedCount, album: albumName } });
    messages.push(description);
    toastManager.primary(
      {
        title: $t('assets_moved_to_album_archived_title', { values: { album: albumName } }),
        description,
        button: { label: $t('view_album'), onclick: () => goto(Route.viewAlbum({ id: album.id })) },
      },
      { timeout: 5000 },
    );
  }

  if (notMovedCount > 0) {
    const notMoved = $t('assets_cannot_be_moved_to_album_count', { values: { count: notMovedCount } });
    messages.push(notMoved);
    toastManager.warning(notMoved);
  }

  if (messages.length > 0) {
    announceAlbumMove(messages.join(' '));
  }
};

export const moveTimelineAssetsToAlbumMutation = (albumName: string) =>
  asMutation(moveTimelineAssetsToAlbum, {
    onSuccess: async (results, [{ id, albumMoveFromTimelineDto }]) => {
      const movedIds = results.filter(({ success }) => success).map(({ id }) => id);
      if (movedIds.length > 0) {
        eventManager.emit('AlbumAddAssets', { assetIds: movedIds, albumIds: [id] });
        eventManager.emit('AssetsArchive', movedIds);
      }

      notifyMoveFromTimeline(
        await getFormatter(),
        { id, name: albumName },
        movedIds.length,
        albumMoveFromTimelineDto.assetIds.length - movedIds.length,
      );
      await onAlbumAssetsChange([id]);
    },
    meta: { error: { toast: 'errors.error_moving_assets_to_album' } },
  });

export const albumMoveBatchSize = 1000;

export type AlbumAssetsMove = { sourceAlbumId: string; targetAlbumId: string; assetIds: string[] };

const moveAlbumAssetsInBatches = async ({ sourceAlbumId, targetAlbumId, assetIds }: AlbumAssetsMove) => {
  const movedIds: string[] = [];
  for (let start = 0; start < assetIds.length; start += albumMoveBatchSize) {
    const batch = assetIds.slice(start, start + albumMoveBatchSize);
    try {
      const results = await moveAssetsToAlbum({
        id: sourceAlbumId,
        albumMoveAssetsDto: { targetAlbumId, assetIds: batch },
      });
      movedIds.push(...results.filter(({ success }) => success).map(({ id }) => id));
    } catch (error) {
      if (movedIds.length === 0) {
        throw error;
      }
      break;
    }
  }
  return movedIds;
};

export const moveAlbumAssetsInBatchesMutation = () =>
  asMutation(moveAlbumAssetsInBatches, {
    onSuccess: async (movedIds, [{ sourceAlbumId, targetAlbumId }]) => {
      if (movedIds.length > 0) {
        eventManager.emit('AlbumRemoveAssets', { assetIds: movedIds, albumIds: [sourceAlbumId] });
      }
      await onAlbumAssetsChange([sourceAlbumId, targetAlbumId]);
    },
    meta: { error: { toast: 'errors.error_moving_assets_to_album' } },
  });

const albumNotEmptyStatus = 409;

const deleteAlbumWhenEmpty = async (...args: Parameters<typeof deleteAlbumIfEmpty>) => {
  try {
    await deleteAlbumIfEmpty(...args);
    return true;
  } catch (error) {
    if (isHttpError(error) && error.status === albumNotEmptyStatus) {
      return false;
    }
    throw error;
  }
};

const onAlbumDeleted = (id: string) => {
  queryClient.removeQueries({ queryKey: getAlbumInfoQuery(id).queryKey });
  return Promise.all([
    invalidateAlbums(),
    queryClient.invalidateQueries({ queryKey: getAllSharedLinksQuery().queryKey, exact: true }),
  ]);
};

export const deleteAlbumIfEmptyMutation = () =>
  asMutation(deleteAlbumWhenEmpty, {
    onSuccess: (deleted, [{ id }]) => (deleted ? onAlbumDeleted(id) : invalidateAlbum(id)),
    meta: { error: { toast: 'errors.unable_to_delete_album' } },
  });

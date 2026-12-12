import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { invalidateAlbum, invalidateAlbums } from '#lib/queries/album.query.ts';
import { asMutation } from '#lib/queries/client.ts';
import { Route } from '#lib/route.ts';
import { announceAlbumMove } from '#lib/utils/album-move-announcer.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { moveAssetsToAlbum, searchAssets } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import type { MessageFormatter } from 'svelte-i18n';
import { goto } from '$app/navigation';

export const albumMergeBatchSize = 1000;

const searchAlbumAssets = (albumId: string, size: number, cursor?: string) =>
  searchAssets({ metadataSearchDto: { filter: { albumIds: { any: [albumId] } }, size, cursor } });

export const getAlbumAssetIds = async (albumId: string) => {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const { assets } = await searchAlbumAssets(albumId, albumMergeBatchSize, cursor);
    ids.push(...assets.items.map(({ id }) => id));
    cursor = assets.nextCursor ?? undefined;
  } while (cursor);
  return ids;
};

type SourceState = 'empty' | 'not-empty' | 'unknown';

const getSourceState = async (albumId: string): Promise<SourceState> => {
  try {
    const { assets } = await searchAlbumAssets(albumId, 1);
    return assets.items.length === 0 ? 'empty' : 'not-empty';
  } catch {
    return 'unknown';
  }
};

export type AlbumMergeRequest = { sourceAlbumId: string; targetAlbumId: string; assetIds: string[] };

export type AlbumMergeOutcome = {
  movedIds: string[];
  notMovedCount: number;
  sourceState: SourceState;
  canDeleteSource: boolean;
};

const moveInBatches = async ({ sourceAlbumId, targetAlbumId, assetIds }: AlbumMergeRequest) => {
  const movedIds: string[] = [];
  for (let start = 0; start < assetIds.length; start += albumMergeBatchSize) {
    const batch = assetIds.slice(start, start + albumMergeBatchSize);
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

export const mergeAlbumAssets = async (request: AlbumMergeRequest): Promise<AlbumMergeOutcome> => {
  const movedIds = await moveInBatches(request);
  const notMovedCount = request.assetIds.length - movedIds.length;
  const sourceState = notMovedCount === 0 ? await getSourceState(request.sourceAlbumId) : 'not-empty';
  return { movedIds, notMovedCount, sourceState, canDeleteSource: sourceState === 'empty' };
};

type AlbumNames = { source: string; target: string };

const getKeptTitle = ($t: MessageFormatter, names: AlbumNames, { notMovedCount, sourceState }: AlbumMergeOutcome) => {
  if (notMovedCount > 0) {
    return $t('assets_cannot_be_moved_to_album_count', { values: { count: notMovedCount } });
  }

  if (sourceState === 'not-empty') {
    return $t('album_merge_source_not_empty', { values: { album: names.source } });
  }
};

const notifySourceKept = ($t: MessageFormatter, names: AlbumNames, outcome: AlbumMergeOutcome) => {
  const title = getKeptTitle($t, names, outcome);
  const description = $t('album_merge_partial_description', {
    values: { count: outcome.movedIds.length, source: names.source, target: names.target },
  });
  if (title) {
    toastManager.warning({ title, description });
    announceAlbumMove(`${title} ${description}`);
    return;
  }

  toastManager.warning(description);
  announceAlbumMove(description);
};

export const mergeAlbumAssetsMutation = (names: AlbumNames) =>
  asMutation(mergeAlbumAssets, {
    onSuccess: async (outcome, [{ sourceAlbumId, targetAlbumId }]) => {
      if (outcome.movedIds.length > 0) {
        eventManager.emit('AlbumRemoveAssets', { assetIds: outcome.movedIds, albumIds: [sourceAlbumId] });
      }

      if (!outcome.canDeleteSource) {
        notifySourceKept(await getFormatter(), names, outcome);
      }

      await Promise.all([invalidateAlbum(sourceAlbumId), invalidateAlbum(targetAlbumId), invalidateAlbums()]);
    },
    meta: { error: { toast: 'errors.error_moving_assets_to_album' } },
  });

export const notifyAlbumMerged = ($t: MessageFormatter, target: { id: string; name: string }, movedCount: number) => {
  const description = $t('assets_merged_into_album_count', { values: { count: movedCount, album: target.name } });
  toastManager.primary(
    {
      description,
      button: { label: $t('view_album'), onclick: () => goto(Route.viewAlbum({ id: target.id })) },
    },
    { timeout: 5000 },
  );
  announceAlbumMove(description);
};

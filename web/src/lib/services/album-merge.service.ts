import { albumMergeManager } from '#lib/managers/album-merge-manager.svelte.ts';
import AlbumMergeConfirmModal from '#lib/modals/AlbumMergeConfirmModal.svelte';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import { deleteAlbumIfEmptyMutation, moveAlbumAssetsInBatchesMutation } from '#lib/queries/album-move.query.ts';
import { executeMutation } from '#lib/queries/client.ts';
import { getAlbumAssetIds } from '#lib/queries/search.query.ts';
import { Route } from '#lib/route.ts';
import { announceAlbumMove } from '#lib/utils/album-move-announcer.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager, toastManager, type ActionItem } from '@immich/ui';
import { mdiCallMerge } from '@mdi/js';
import type { MessageFormatter } from 'svelte-i18n';
import { goto } from '$app/navigation';
import { page } from '$app/state';

const loadAssetIds = async ($t: MessageFormatter, album: AlbumResponseDto) => {
  try {
    return await getAlbumAssetIds(album.id);
  } catch (error) {
    handleError(error, $t('errors.error_moving_assets_to_album'));
  }
};

type AlbumNames = { source: string; target: string };

const notifySourceKept = ($t: MessageFormatter, names: AlbumNames, movedCount: number, title: string) => {
  const description = $t('album_merge_partial_description', {
    values: { count: movedCount, source: names.source, target: names.target },
  });
  toastManager.warning({ title, description });
  announceAlbumMove(`${title} ${description}`);
};

const notifyAlbumMerged = ($t: MessageFormatter, target: { id: string; name: string }, movedCount: number) => {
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

const runMerge = async ($t: MessageFormatter, sourceAlbum: AlbumResponseDto): Promise<boolean> => {
  const albums = (await modalManager.show(AlbumPickerModal, {
    title: $t('merge_into_another_album'),
    excludedAlbumIds: [sourceAlbum.id],
    multiple: false,
  })) as AlbumResponseDto[] | undefined;
  const targetAlbum = albums?.[0];
  if (!targetAlbum) {
    return false;
  }

  const assetIds = await loadAssetIds($t, sourceAlbum);
  if (!assetIds) {
    return false;
  }

  const names = {
    source: sourceAlbum.albumName || $t('unnamed_album'),
    target: targetAlbum.albumName || $t('unnamed_album'),
  };
  const confirmed = (await modalManager.show(AlbumMergeConfirmModal, {
    sourceName: names.source,
    targetName: names.target,
    assetCount: assetIds.length,
  })) as boolean | undefined;
  if (!confirmed) {
    return false;
  }

  const movedIds = await executeMutation(
    () => moveAlbumAssetsInBatchesMutation(),
    [{ sourceAlbumId: sourceAlbum.id, targetAlbumId: targetAlbum.id, assetIds }],
  );
  if (!movedIds) {
    return false;
  }

  const notMovedCount = assetIds.length - movedIds.length;
  if (notMovedCount > 0) {
    const title = $t('assets_cannot_be_moved_to_album_count', { values: { count: notMovedCount } });
    notifySourceKept($t, names, movedIds.length, title);
    return false;
  }

  const deleted = await executeMutation(() => deleteAlbumIfEmptyMutation(), [{ id: sourceAlbum.id }]);
  if (deleted === false) {
    const title = $t('album_merge_source_not_empty', { values: { album: names.source } });
    notifySourceKept($t, names, movedIds.length, title);
    return false;
  }

  notifyAlbumMerged($t, { id: targetAlbum.id, name: names.target }, movedIds.length);
  if (deleted && page.params.albumId === sourceAlbum.id) {
    await goto(Route.viewAlbum({ id: targetAlbum.id }));
  }
  return deleted === true;
};

export const mergeAlbum = async ($t: MessageFormatter, sourceAlbum: AlbumResponseDto): Promise<boolean> =>
  (await albumMergeManager.run(sourceAlbum.id, () => runMerge($t, sourceAlbum))) ?? false;

export const getMergeAlbumAction = ($t: MessageFormatter, album: AlbumResponseDto, isOwned: boolean): ActionItem => ({
  title: $t('merge_into_another_album'),
  icon: mdiCallMerge,
  $if: () => isOwned && !album.shared && album.assetCount > 0,
  onAction: () => void mergeAlbum($t, album),
});

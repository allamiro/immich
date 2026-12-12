import AlbumMergeConfirmModal from '#lib/modals/AlbumMergeConfirmModal.svelte';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import { getAlbumAssetIds, mergeAlbumAssetsMutation, notifyAlbumMerged } from '#lib/queries/album-merge.query.ts';
import { deleteAlbumMutation } from '#lib/queries/album.query.ts';
import { executeMutation } from '#lib/queries/client.ts';
import { Route } from '#lib/route.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager, type ActionItem } from '@immich/ui';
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

const deleteMergedAlbum = async (album: AlbumResponseDto) => {
  let deleted = false;
  await executeMutation(
    () => deleteAlbumMutation({ error: { toast: 'errors.unable_to_delete_album' } }),
    [{ id: album.id }],
    { onSuccess: () => (deleted = true) },
  );
  return deleted;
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

  const outcome = await executeMutation(
    () => mergeAlbumAssetsMutation(names),
    [{ sourceAlbumId: sourceAlbum.id, targetAlbumId: targetAlbum.id, assetIds }],
  );
  if (!outcome?.canDeleteSource) {
    return false;
  }

  const deleted = await deleteMergedAlbum(sourceAlbum);
  notifyAlbumMerged($t, { id: targetAlbum.id, name: names.target }, outcome.movedIds.length);
  if (deleted && page.params.albumId === sourceAlbum.id) {
    await goto(Route.viewAlbum({ id: targetAlbum.id }));
  }
  return deleted;
};

let isMerging = false;

export const mergeAlbum = async ($t: MessageFormatter, sourceAlbum: AlbumResponseDto): Promise<boolean> => {
  if (isMerging) {
    return false;
  }

  isMerging = true;
  try {
    return await runMerge($t, sourceAlbum);
  } finally {
    isMerging = false;
  }
};

export const getMergeAlbumAction = ($t: MessageFormatter, album: AlbumResponseDto, isOwned: boolean): ActionItem => ({
  title: $t('merge_into_another_album'),
  icon: mdiCallMerge,
  $if: () => isOwned && !album.shared && album.assetCount > 0,
  onAction: () => void mergeAlbum($t, album),
});

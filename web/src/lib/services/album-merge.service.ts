import { albumMergeManager } from '#lib/managers/album-merge-manager.svelte.ts';
import AlbumMergeConfirmModal from '#lib/modals/AlbumMergeConfirmModal.svelte';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager, type ActionItem } from '@immich/ui';
import { mdiCallMerge } from '@mdi/js';
import type { MessageFormatter } from 'svelte-i18n';

export const mergeAlbum = ($t: MessageFormatter, sourceAlbum: AlbumResponseDto) =>
  albumMergeManager.merge(sourceAlbum, {
    chooseTarget: async () => {
      const albums = (await modalManager.show(AlbumPickerModal, {
        title: $t('merge_into_another_album'),
        excludedAlbumIds: [sourceAlbum.id],
        multiple: false,
      })) as AlbumResponseDto[] | undefined;
      return albums?.[0];
    },
    confirm: async (names, assetCount) =>
      !!(await modalManager.show(AlbumMergeConfirmModal, {
        sourceName: names.source,
        targetName: names.target,
        assetCount,
      })),
  });

export const getMergeAlbumAction = ($t: MessageFormatter, album: AlbumResponseDto, isOwned: boolean): ActionItem => ({
  title: $t('merge_into_another_album'),
  icon: mdiCallMerge,
  $if: () => isOwned && !album.shared && album.assetCount > 0,
  onAction: () => void mergeAlbum($t, album),
});

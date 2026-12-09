import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import AssetMoveToAlbumModal from '#lib/modals/AssetMoveToAlbumModal.svelte';
import { isAlbumOwner } from '#lib/services/album.service.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager, type ActionItem } from '@immich/ui';
import { mdiTransferRight } from '@mdi/js';
import type { MessageFormatter } from 'svelte-i18n';

export const getMoveToAlbumAction = ($t: MessageFormatter, album?: AlbumResponseDto): ActionItem => {
  const assetIds = assetMultiSelectManager.assets.map((asset) => asset.id);
  const ownsAlbum = !!album && isAlbumOwner(album);

  return {
    title: $t('move_to_album'),
    icon: mdiTransferRight,
    $if: () => !!album && (ownsAlbum || assetMultiSelectManager.isAllUserOwned),
    onAction: async () => {
      if (await modalManager.show(AssetMoveToAlbumModal, { assetIds, sourceAlbum: album! })) {
        assetMultiSelectManager.clear();
      }
    },
  };
};

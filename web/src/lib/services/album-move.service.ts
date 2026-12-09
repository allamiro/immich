import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import AssetMoveToAlbumModal from '#lib/modals/AssetMoveToAlbumModal.svelte';
import type { AlbumResponseDto } from '@immich/sdk';
import { modalManager, type ActionItem } from '@immich/ui';
import { mdiTransferRight } from '@mdi/js';
import type { MessageFormatter } from 'svelte-i18n';

export const getMoveToAlbumAction = ($t: MessageFormatter, album?: AlbumResponseDto): ActionItem => {
  const assetIds = assetMultiSelectManager.assets.map((asset) => asset.id);
  const isAlbumOwner = album?.albumUsers[0].user.id === authManager.user.id;

  return {
    title: $t('move_to_album'),
    icon: mdiTransferRight,
    $if: () => !!album && (isAlbumOwner || assetMultiSelectManager.isAllUserOwned),
    onAction: async () => {
      if (await modalManager.show(AssetMoveToAlbumModal, { assetIds, sourceAlbum: album! })) {
        assetMultiSelectManager.clear();
      }
    },
  };
};

import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getAssetInfo, getStack } from '@immich/sdk';

export const showStackCreatedOnServer = async (assetIds: string[] | undefined) => {
  const [assetId] = assetIds ?? [];
  if (!assetId) {
    return;
  }

  const asset = await getAssetInfo({ ...authManager.params, id: assetId }).catch(() => null);
  if (!asset?.stack) {
    return;
  }

  const stack = await getStack({ id: asset.stack.id }).catch(() => null);
  if (stack) {
    eventManager.emit('StackCreate', stack);
  }
};

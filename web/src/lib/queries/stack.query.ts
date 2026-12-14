import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getAssetInfoQuery } from '#lib/queries/asset.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { getStack } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export const getStackQuery = (id: string) =>
  queryOptions({
    queryKey: ['stacks', id],
    queryFn: ({ signal }) => getStack({ id }, { signal }),
  });

export const showStackCreatedOnServer = async (assetIds: string[] | undefined) => {
  const [assetId] = assetIds ?? [];
  if (!assetId) {
    return;
  }

  const asset = await queryClient.query(getAssetInfoQuery({ ...authManager.params, id: assetId })).catch(() => null);
  if (!asset?.stack) {
    return;
  }

  const stack = await queryClient.query({ ...getStackQuery(asset.stack.id), staleTime: 0 }).catch(() => null);
  if (stack) {
    eventManager.emit('StackCreate', stack);
  }
};

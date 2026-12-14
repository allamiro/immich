import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { getAssetInfoQuery } from '#lib/queries/asset.query.ts';
import { asMutation, queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import { createStack, deleteStacks, getStack, removeAssetFromStack, updateStack } from '@immich/sdk';
import { queryOptions, type MutationMeta } from '@tanstack/svelte-query';

export const getStackQuery = (id: string) =>
  queryOptions({
    queryKey: QueryKeys.stack({ id }),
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

export const createStackMutation = () =>
  asMutation(createStack, {
    onSuccess: (stack) => {
      queryClient.setQueryData(getStackQuery(stack.id).queryKey, stack);
      eventManager.emit('StackCreate', stack);
    },
    meta: { error: { toast: 'errors.failed_to_stack_assets' } },
  });

export const updateStackMutation = () =>
  asMutation(updateStack, {
    onSuccess: (stack) => {
      queryClient.setQueryData(getStackQuery(stack.id).queryKey, stack);
      eventManager.emit('StackUpdate', stack);
    },
    meta: { error: { toast: 'errors.something_went_wrong' } },
  });

export const removeAssetFromStackMutation = () =>
  asMutation(removeAssetFromStack, {
    onSuccess: (_, [{ id }]) => queryClient.invalidateQueries({ queryKey: QueryKeys.stack({ id }) }),
    meta: { success: { toast: 'removed_from_stack' }, error: { toast: 'errors.failed_to_unstack_assets' } },
  });

export const deleteStacksMutation = (meta?: MutationMeta) =>
  asMutation(deleteStacks, {
    onSuccess: (_, [{ bulkIdsDto }]) => {
      for (const id of bulkIdsDto.ids) {
        queryClient.removeQueries({ queryKey: QueryKeys.stack({ id }) });
      }
    },
    meta: meta ?? { error: { toast: 'errors.failed_to_unstack_assets' } },
  });

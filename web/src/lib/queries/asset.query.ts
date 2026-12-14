import { getAssetInfo } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export type AssetInfoParams = Parameters<typeof getAssetInfo>[0];

export const getAssetInfoQuery = (params: AssetInfoParams) =>
  queryOptions({
    queryKey: ['assets', params],
    queryFn: ({ signal }) => getAssetInfo(params, { signal }),
    staleTime: 0,
  });

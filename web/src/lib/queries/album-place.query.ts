import { QueryKeys } from '#lib/queries/query-keys.ts';
import { getAlbumPlaces } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export const getAlbumPlacesQuery = () =>
  queryOptions({
    queryKey: QueryKeys.albumPlaces(),
    queryFn: ({ signal }) => getAlbumPlaces({ signal }),
    staleTime: 0,
  });

import { queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import { getAlbumPlaces } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';
import { isEqual } from 'lodash-es';

export const getAlbumPlacesQuery = () =>
  queryOptions({
    queryKey: QueryKeys.albumPlaces(),
    queryFn: ({ signal }) => getAlbumPlaces({ signal }),
    staleTime: 0,
  });

const isAlbumPlacesRefreshPending = () => {
  const state = queryClient.getQueryState(QueryKeys.albumPlaces());
  return !state || state.isInvalidated || state.fetchStatus === 'fetching';
};

const refreshAlbumPlaces = () => {
  if (!isAlbumPlacesRefreshPending()) {
    void queryClient.invalidateQueries({ queryKey: QueryKeys.albumPlaces(), exact: true });
  }
};

export const refreshAlbumPlacesWithAlbums = () =>
  queryClient.getQueryCache().subscribe((event) => {
    const isAlbumListInvalidated =
      event.type === 'updated' &&
      event.action.type === 'invalidate' &&
      isEqual(event.query.queryKey, QueryKeys.albums());

    if (isAlbumListInvalidated) {
      setTimeout(refreshAlbumPlaces, 0);
    }
  });

import { albumsQueryKey } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { getAlbumPlaces } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';
import { isEqual } from 'lodash-es';

export const albumPlacesQueryKey = [...albumsQueryKey, 'statistics', 'places'];

export const getAlbumPlacesQuery = () =>
  queryOptions({
    queryKey: albumPlacesQueryKey,
    queryFn: ({ signal }) => getAlbumPlaces({ signal }),
    staleTime: 0,
  });

const isAlbumPlacesRefreshPending = () => {
  const state = queryClient.getQueryState(albumPlacesQueryKey);
  return !state || state.isInvalidated || state.fetchStatus === 'fetching';
};

const refreshAlbumPlaces = () => {
  if (!isAlbumPlacesRefreshPending()) {
    void queryClient.invalidateQueries({ queryKey: albumPlacesQueryKey, exact: true });
  }
};

export const refreshAlbumPlacesWithAlbums = () =>
  queryClient.getQueryCache().subscribe((event) => {
    const isAlbumListInvalidated =
      event.type === 'updated' && event.action.type === 'invalidate' && isEqual(event.query.queryKey, albumsQueryKey);

    if (isAlbumListInvalidated) {
      setTimeout(refreshAlbumPlaces, 0);
    }
  });

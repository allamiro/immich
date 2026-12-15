import { albumsQueryKey } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { getAlbumPlaces } from '@immich/sdk';
import { queryOptions, type QueryCacheNotifyEvent, type QueryKey } from '@tanstack/svelte-query';
import { isEqual } from 'lodash-es';

export const albumPlacesQueryKey = [...albumsQueryKey, 'statistics', 'places'];

export const getAlbumPlacesQuery = () =>
  queryOptions({
    queryKey: albumPlacesQueryKey,
    queryFn: ({ signal }) => getAlbumPlaces({ signal }),
    staleTime: 0,
  });

const isInvalidationOf = (event: QueryCacheNotifyEvent, queryKey: QueryKey) =>
  event.type === 'updated' && event.action.type === 'invalidate' && isEqual(event.query.queryKey, queryKey);

export const refreshAlbumPlacesWithAlbums = () => {
  let isCollectingInvalidations = false;
  let werePlacesInvalidated = false;

  const refreshPlacesLeftBehind = () => {
    const arePlacesLeftBehind = !werePlacesInvalidated;
    isCollectingInvalidations = false;
    werePlacesInvalidated = false;
    if (arePlacesLeftBehind) {
      void queryClient.invalidateQueries({ queryKey: albumPlacesQueryKey, exact: true });
    }
  };

  return queryClient.getQueryCache().subscribe((event) => {
    const places = isInvalidationOf(event, albumPlacesQueryKey);
    if (!places && !isInvalidationOf(event, albumsQueryKey)) {
      return;
    }

    werePlacesInvalidated ||= places;
    if (!isCollectingInvalidations) {
      isCollectingInvalidations = true;
      queueMicrotask(refreshPlacesLeftBehind);
    }
  });
};

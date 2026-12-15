import { queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import { getAlbumPlaces } from '@immich/sdk';
import { queryOptions, type QueryCacheNotifyEvent, type QueryKey } from '@tanstack/svelte-query';
import { isEqual } from 'lodash-es';

export const getAlbumPlacesQuery = () =>
  queryOptions({
    queryKey: QueryKeys.albumPlaces(),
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
      void queryClient.invalidateQueries({ queryKey: QueryKeys.albumPlaces(), exact: true });
    }
  };

  return queryClient.getQueryCache().subscribe((event) => {
    const places = isInvalidationOf(event, QueryKeys.albumPlaces());
    if (!places && !isInvalidationOf(event, QueryKeys.albums())) {
      return;
    }

    werePlacesInvalidated ||= places;
    if (!isCollectingInvalidations) {
      isCollectingInvalidations = true;
      queueMicrotask(refreshPlacesLeftBehind);
    }
  });
};

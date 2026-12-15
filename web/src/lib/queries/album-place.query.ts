import { albumsQueryKey } from '#lib/queries/album.query.ts';
import { getAlbumPlaces } from '@immich/sdk';
import { queryOptions } from '@tanstack/svelte-query';

export const albumPlacesQueryKey = [...albumsQueryKey, 'statistics', 'places'];

export const getAlbumPlacesQuery = () =>
  queryOptions({
    queryKey: albumPlacesQueryKey,
    queryFn: ({ signal }) => getAlbumPlaces({ signal }),
    staleTime: 0,
  });

import { getAlbumPlacesQuery } from '#lib/queries/album-place.query.ts';
import { getAlbumStatisticsQuery, invalidateAlbums } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { test } from '#test/unit/fixtures.ts';
import type { AlbumPlaceResponseDto } from '@immich/sdk';
import { describe, expect } from 'vitest';

const places: AlbumPlaceResponseDto[] = [
  { albumId: 'album-1', country: 'France', countryCount: 1 },
  { albumId: 'album-2', country: null, countryCount: 3 },
];

describe('getAlbumPlacesQuery', () => {
  test('reads the album places from the server', async ({ api }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });

    await expect(queryClient.fetchQuery(getAlbumPlacesQuery())).resolves.toEqual(places);

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    expect(api.getAlbumPlaces.calls).toHaveLength(1);
  });

  test('rejects when the server fails', async ({ api }) => {
    api.on({ getAlbumPlaces: () => ({ status: 500, json: { message: 'Internal server error' } }) });

    await expect(queryClient.fetchQuery(getAlbumPlacesQuery())).rejects.toBeDefined();

    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
    expect(queryClient.getQueryData(getAlbumPlacesQuery().queryKey)).toBeUndefined();
  });

  test('reads the places again on every use', () => {
    expect(getAlbumPlacesQuery().staleTime).toBe(0);
  });

  test('is refreshed together with the albums', async ({ api }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await queryClient.fetchQuery(getAlbumPlacesQuery());
    queryClient.setQueryData(getAlbumStatisticsQuery().queryKey, { owned: 0, shared: 0, notShared: 0 });

    await invalidateAlbums();

    expect(queryClient.getQueryState(getAlbumPlacesQuery().queryKey)?.isInvalidated).toBe(true);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });
});

import { resourceManager } from '#lib/managers/resource-manager.svelte.ts';
import { getAlbumPlacesQuery, refreshAlbumPlacesWithAlbums } from '#lib/queries/album-place.query.ts';
import { getAlbumStatisticsQuery, invalidateAlbums } from '#lib/queries/album.query.ts';
import { queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import { test } from '#test/unit/fixtures.ts';
import type { AlbumPlaceResponseDto } from '@immich/sdk';
import { QueryObserver } from '@tanstack/svelte-query';
import { noop } from 'lodash-es';
import { afterEach, describe, expect, vi } from 'vitest';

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

describe('refreshAlbumPlacesWithAlbums', () => {
  let stops: Array<() => void> = [];

  const letRefreshesRun = () => new Promise((resolve) => setTimeout(resolve, 50));

  const watchPlaces = async ({ followAlbums }: { followAlbums: boolean }) => {
    queryClient.setQueryData(QueryKeys.albums(), []);
    stops = [
      new QueryObserver(queryClient, getAlbumPlacesQuery()).subscribe(noop),
      new QueryObserver(queryClient, {
        queryKey: QueryKeys.albums(),
        queryFn: () => [],
        staleTime: Infinity,
      }).subscribe(noop),
    ];
    if (followAlbums) {
      stops.push(refreshAlbumPlacesWithAlbums());
    }
    await vi.waitFor(() => expect(queryClient.getQueryState(QueryKeys.albumPlaces())?.status).toBe('success'));
    await letRefreshesRun();
  };

  afterEach(() => {
    for (const stop of stops) {
      stop();
    }
    stops = [];
    queryClient.clear();
  });

  test('reads the places again when an album changes elsewhere', async ({ api, settle }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await watchPlaces({ followAlbums: true });
    const callsBefore = api.getAlbumPlaces.calls.length;

    resourceManager.handleEvent({ changed: ['/albums/album-1'], deleted: [], correlationId: 'another-device.1' });

    await vi.waitFor(() => expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore + 1), { timeout: 3000 });
    await letRefreshesRun();
    await settle();
    expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore + 1);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });

  test('reads the places again when an album changes during a refresh', async ({ api, settle }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await watchPlaces({ followAlbums: true });
    const callsBefore = api.getAlbumPlaces.calls.length;
    let answerPlaces = noop;
    const untilAnswered = new Promise<void>((resolve) => (answerPlaces = resolve));
    api.on({
      getAlbumPlaces: async () => {
        await untilAnswered;
        return { json: places };
      },
    });

    resourceManager.handleEvent({ changed: ['/albums/album-1'], deleted: [], correlationId: 'another-device.1' });
    await vi.waitFor(() => expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore + 1), { timeout: 3000 });
    resourceManager.handleEvent({ changed: ['/albums/album-2'], deleted: [], correlationId: 'another-device.2' });

    await vi.waitFor(() => expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore + 2), { timeout: 3000 });
    answerPlaces();
    await vi.waitFor(() => expect(queryClient.getQueryState(QueryKeys.albumPlaces())?.fetchStatus).toBe('idle'), {
      timeout: 3000,
    });
    await settle();
    expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore + 2);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });

  test('reads the places once when the albums are refreshed here', async ({ api, settle }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await watchPlaces({ followAlbums: true });
    const callsBefore = api.getAlbumPlaces.calls.length;

    await invalidateAlbums();
    await letRefreshesRun();
    await settle();

    expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore + 1);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });

  test('leaves the places alone when nothing follows the albums', async ({ api, settle }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await watchPlaces({ followAlbums: false });
    const callsBefore = api.getAlbumPlaces.calls.length;

    resourceManager.handleEvent({ changed: ['/albums/album-1'], deleted: [], correlationId: 'another-device.1' });
    await letRefreshesRun();
    await settle();

    expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });

  test('ignores other lists being refreshed', async ({ api, settle }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await watchPlaces({ followAlbums: true });
    queryClient.setQueryData(['people'], []);
    const callsBefore = api.getAlbumPlaces.calls.length;

    await queryClient.invalidateQueries({ queryKey: ['people'], exact: true });
    await letRefreshesRun();
    await settle();

    expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });

  test('stops following the albums once it is unsubscribed', async ({ api, settle }) => {
    api.on({ getAlbumPlaces: () => ({ json: places }) });
    await watchPlaces({ followAlbums: true });
    stops.pop()?.();
    const callsBefore = api.getAlbumPlaces.calls.length;

    resourceManager.handleEvent({ changed: ['/albums/album-1'], deleted: [], correlationId: 'another-device.1' });
    await letRefreshesRun();
    await settle();

    expect(api.getAlbumPlaces.calls).toHaveLength(callsBefore);
    expect(api.getAlbumPlaces).toHaveBeenCalledWith({});
  });
});

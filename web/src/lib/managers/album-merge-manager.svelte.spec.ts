import { albumMergeManager, type AlbumMergeSteps } from '#lib/managers/album-merge-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { resetPage, setPage } from '#test/unit/mocks/app-state.svelte.ts';
import type { MockRouter } from '#test/unit/mocks/router.ts';
import { BulkIdErrorReason, type AlbumResponseDto, type BulkIdResponseDto, type MetadataSearchDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { init, register, waitLocale } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type MockInstance } from 'vitest';

const sourceAlbum = factory.album({ albumName: 'Holiday', assetCount: 3 });
const targetAlbum = factory.album({ albumName: 'Trip' });
const assetIds = ['asset-1', 'asset-2', 'asset-3'];

const succeeded = (id: string): BulkIdResponseDto => ({ id, success: true });
const failed = (id: string): BulkIdResponseDto => ({ id, success: false, error: BulkIdErrorReason.NoPermission });
const searchPage = (ids: string[], nextCursor: string | null = null) => ({
  json: {
    albums: { total: 0, count: 0, items: [], facets: [] },
    assets: {
      total: ids.length,
      count: ids.length,
      items: ids.map((id) => factory.asset({ id })),
      facets: [],
      nextPage: null,
      nextCursor,
    },
  },
});
const serverError = () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } });

const conflict = () => ({ status: 409, json: { message: 'Album is not empty', statusCode: 409 } });
const albumAssets = (ids: string[]) => () => searchPage(ids);

const listBody = (cursor?: string) => ({ filter: { albumIds: { any: [sourceAlbum.id] } }, size: 1000, cursor });
const sourcePath = `/albums/${sourceAlbum.id}`;
const onSource = { albumId: sourceAlbum.id };

const visit = async (router: MockRouter, path: string, params: Record<string, string>) => {
  await router.goto(path, params);
  setPage({ url: router.url, params });
};

const steps = (target: AlbumResponseDto | null = targetAlbum, confirmed = true) => ({
  chooseTarget: vi.fn<AlbumMergeSteps['chooseTarget']>(() => Promise.resolve(target ?? undefined)),
  confirm: vi.fn<AlbumMergeSteps['confirm']>(() => Promise.resolve(confirmed)),
});

describe('AlbumMergeManager', () => {
  let primary: MockInstance<typeof toastManager.primary>;
  let warning: MockInstance<typeof toastManager.warning>;
  let danger: MockInstance<typeof toastManager.danger>;
  let emit: MockInstance<typeof eventManager.emit>;

  beforeAll(async () => {
    await init({ fallbackLocale: 'en-US' });
    register('en-US', () => import('#i18n/en.json'));
    await waitLocale('en-US');
  });

  beforeEach(() => {
    primary = vi.spyOn(toastManager, 'primary');
    warning = vi.spyOn(toastManager, 'warning');
    danger = vi.spyOn(toastManager, 'danger');
    emit = vi.spyOn(eventManager, 'emit');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetPage();
  });

  test('moves every asset, deletes the empty source album and opens the target', async ({ api, router, settle }) => {
    await visit(router, sourcePath, onSource);
    const mergeSteps = steps();
    api.on({
      searchAssets: albumAssets(assetIds),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
      deleteAlbumIfEmpty: () => ({ status: 204 }),
    });

    const merged = await albumMergeManager.merge(sourceAlbum, mergeSteps);
    await settle();

    expect(merged).toBe(true);
    expect(mergeSteps.confirm).toHaveBeenCalledExactlyOnceWith({ source: 'Holiday', target: 'Trip' }, 3);
    expect(api.searchAssets.calls).toHaveLength(1);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody() });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: sourceAlbum.id } });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        description: 'Merged 3 assets into Trip',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(warning).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('AlbumRemoveAssets', { assetIds, albumIds: [sourceAlbum.id] });
    expect(router.url.pathname).toBe(`/albums/${targetAlbum.id}`);
    expect(albumMergeManager.isMerging(sourceAlbum.id)).toBe(false);
  });

  test('opens the target album from the success toast', async ({ api, router, settle }) => {
    await visit(router, sourcePath, onSource);
    api.on({
      searchAssets: albumAssets(['asset-1']),
      moveAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }),
      deleteAlbumIfEmpty: () => ({ status: 204 }),
    });

    await albumMergeManager.merge(sourceAlbum, steps());
    await settle();
    await visit(router, '/albums', {});

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(api.deleteAlbumIfEmpty).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Merged 1 asset into Trip' }),
      { timeout: 5000 },
    );
    const [toast] = primary.mock.calls[0];
    await (toast as { button: { onclick: () => unknown } }).button.onclick();
    expect(router.url.pathname).toBe(`/albums/${targetAlbum.id}`);
  });

  test('lists every page of a large album and moves it in batches of 1000', async ({ api, settle }) => {
    const ids = Array.from({ length: 2500 }, (_, index) => `asset-${index}`);
    const pages = [ids.slice(0, 1000), ids.slice(1000, 2000), ids.slice(2000)];
    const mergeSteps = steps();
    api.on({
      searchAssets: ({ body }: { body: MetadataSearchDto }) => {
        const index = body.cursor ? Number(body.cursor) : 0;
        return searchPage(pages[index], index < pages.length - 1 ? String(index + 1) : null);
      },
      moveAssetsToAlbum: ({ body }: { body: { assetIds: string[] } }) => ({
        json: body.assetIds.map((id) => succeeded(id)),
      }),
      deleteAlbumIfEmpty: () => ({ status: 204 }),
    });

    const merged = await albumMergeManager.merge(sourceAlbum, mergeSteps);
    await settle();

    expect(merged).toBe(true);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody() });
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody('1') });
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody('2') });
    expect(mergeSteps.confirm).toHaveBeenCalledExactlyOnceWith({ source: 'Holiday', target: 'Trip' }, 2500);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(3);
    for (const page of pages) {
      expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
        params: { id: sourceAlbum.id },
        body: { targetAlbumId: targetAlbum.id, assetIds: page },
      });
    }
    expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: sourceAlbum.id } });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Merged 2,500 assets into Trip' }),
      { timeout: 5000 },
    );
  });

  test('does nothing when no target album is chosen', async ({ api }) => {
    const mergeSteps = steps(null);

    const merged = await albumMergeManager.merge(sourceAlbum, mergeSteps);

    expect(merged).toBe(false);
    expect(mergeSteps.confirm).not.toHaveBeenCalled();
    expect(api.searchAssets.calls).toHaveLength(0);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
  });

  test('moves and deletes nothing when the merge is not confirmed', async ({ api }) => {
    const mergeSteps = steps(targetAlbum, false);
    api.on({ searchAssets: albumAssets(assetIds) });

    const merged = await albumMergeManager.merge(sourceAlbum, mergeSteps);

    expect(merged).toBe(false);
    expect(mergeSteps.confirm).toHaveBeenCalledTimes(1);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody() });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
  });

  test('names an unnamed album for the confirmation', async ({ api }) => {
    const mergeSteps = steps(factory.album({ id: targetAlbum.id, albumName: '' }), false);
    api.on({ searchAssets: albumAssets(assetIds) });

    await albumMergeManager.merge(factory.album({ id: sourceAlbum.id, albumName: '' }), mergeSteps);

    expect(api.searchAssets).toHaveBeenCalled();
    expect(mergeSteps.confirm).toHaveBeenCalledExactlyOnceWith({ source: 'Unnamed Album', target: 'Unnamed Album' }, 3);
  });

  test('keeps the source album and counts the failures when some assets could not be moved', async ({
    api,
    router,
    settle,
  }) => {
    await visit(router, sourcePath, onSource);
    api.on({
      searchAssets: albumAssets(assetIds),
      moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-2'), failed('asset-3')] }),
    });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(api.searchAssets.calls).toHaveLength(1);
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
    expect(primary).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith({
      title: 'Could not move 1 asset to the album',
      description: '2 assets moved to Trip. Holiday was kept.',
    });
    expect(emit).toHaveBeenCalledWith('AlbumRemoveAssets', {
      assetIds: ['asset-1', 'asset-2'],
      albumIds: [sourceAlbum.id],
    });
    expect(router.url.pathname).toBe(`/albums/${sourceAlbum.id}`);
  });

  test('keeps the source album when no asset could be moved', async ({ api, settle }) => {
    api.on({
      searchAssets: albumAssets(assetIds),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => failed(id)) }),
    });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
    expect(warning).toHaveBeenCalledExactlyOnceWith({
      title: 'Could not move 3 assets to the album',
      description: 'Nothing was moved. Holiday was kept.',
    });
    expect(emit).not.toHaveBeenCalledWith('AlbumRemoveAssets', expect.anything());
  });

  test('stops at a failed batch, keeps the source album and counts the rest as not moved', async ({ api, settle }) => {
    const ids = Array.from({ length: 2500 }, (_, index) => `asset-${index}`);
    let batch = 0;
    api.on({
      searchAssets: albumAssets(ids),
      moveAssetsToAlbum: ({ body }: { body: { assetIds: string[] } }) =>
        batch++ === 0 ? { json: body.assetIds.map((id) => succeeded(id)) } : serverError(),
    });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(false);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(2);
    for (const batchIds of [ids.slice(0, 1000), ids.slice(1000, 2000)]) {
      expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
        params: { id: sourceAlbum.id },
        body: { targetAlbumId: targetAlbum.id, assetIds: batchIds },
      });
    }
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
    expect(danger).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith({
      title: 'Could not move 1,500 assets to the album',
      description: '1,000 assets moved to Trip. Holiday was kept.',
    });
  });

  test('moves and deletes nothing and shows the move error when the first request fails', async ({
    api,
    logger,
    settle,
  }) => {
    api.on({ searchAssets: albumAssets(assetIds), moveAssetsToAlbum: serverError });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
    expect(warning).not.toHaveBeenCalled();
  });

  test('keeps the source album when the server finds it still has assets after the move', async ({
    api,
    router,
    settle,
  }) => {
    await visit(router, sourcePath, onSource);
    api.on({
      searchAssets: albumAssets(assetIds),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
      deleteAlbumIfEmpty: conflict,
    });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: sourceAlbum.id } });
    expect(danger).not.toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith({
      title: 'Holiday still has assets',
      description: '3 assets moved to Trip. Holiday was kept.',
    });
    expect(emit).toHaveBeenCalledWith('AlbumRemoveAssets', { assetIds, albumIds: [sourceAlbum.id] });
    expect(router.url.pathname).toBe(sourcePath);
  });

  test('reports the moved assets and stays when the source album cannot be deleted', async ({
    api,
    logger,
    router,
    settle,
  }) => {
    await visit(router, sourcePath, onSource);
    api.on({
      searchAssets: albumAssets(assetIds),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
      deleteAlbumIfEmpty: serverError,
    });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: sourceAlbum.id } });
    expect(emit).toHaveBeenCalledWith('AlbumRemoveAssets', { assetIds, albumIds: [sourceAlbum.id] });
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Merged 3 assets into Trip' }),
      { timeout: 5000 },
    );
    expect(router.url.pathname).toBe(`/albums/${sourceAlbum.id}`);
  });

  test('skips a second merge of the same album while one is running', async ({ api, settle }) => {
    const picker = Promise.withResolvers<AlbumResponseDto | undefined>();
    const first = albumMergeManager.merge(sourceAlbum, { ...steps(), chooseTarget: () => picker.promise });
    expect(albumMergeManager.isMerging(sourceAlbum.id)).toBe(true);

    const secondSteps = steps();
    await expect(albumMergeManager.merge(sourceAlbum, secondSteps)).resolves.toBe(false);
    expect(secondSteps.chooseTarget).not.toHaveBeenCalled();

    picker.resolve(undefined);
    await expect(first).resolves.toBe(false);
    await settle();
    expect(albumMergeManager.isMerging(sourceAlbum.id)).toBe(false);

    const thirdSteps = steps(null);
    await expect(albumMergeManager.merge(sourceAlbum, thirdSteps)).resolves.toBe(false);
    expect(thirdSteps.chooseTarget).toHaveBeenCalledTimes(1);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
  });

  test('merges different albums at the same time', async ({ api, settle }) => {
    const otherAlbum = factory.album({ albumName: 'Weekend', assetCount: 1 });
    const picker = Promise.withResolvers<AlbumResponseDto | undefined>();
    const first = albumMergeManager.merge(sourceAlbum, { ...steps(), chooseTarget: () => picker.promise });

    const otherSteps = steps(null);
    await expect(albumMergeManager.merge(otherAlbum, otherSteps)).resolves.toBe(false);
    expect(otherSteps.chooseTarget).toHaveBeenCalledTimes(1);
    expect(albumMergeManager.isMerging(sourceAlbum.id)).toBe(true);
    expect(albumMergeManager.isMerging(otherAlbum.id)).toBe(false);

    picker.resolve(undefined);
    await expect(first).resolves.toBe(false);
    await settle();
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
  });

  test('is idle again after a merge fails', async () => {
    await expect(
      albumMergeManager.merge(sourceAlbum, { ...steps(), chooseTarget: () => Promise.reject(new Error('failed')) }),
    ).rejects.toThrow('failed');
    expect(albumMergeManager.isMerging(sourceAlbum.id)).toBe(false);
  });

  test('stays where the user went when they left the source album during the merge', async ({
    api,
    router,
    settle,
  }) => {
    await visit(router, sourcePath, onSource);
    api.on({
      searchAssets: albumAssets(assetIds),
      moveAssetsToAlbum: () => {
        void visit(router, '/photos', {});
        return { json: assetIds.map((id) => succeeded(id)) };
      },
      deleteAlbumIfEmpty: () => ({ status: 204 }),
    });

    const merged = await albumMergeManager.merge(sourceAlbum, steps());
    await settle();

    expect(merged).toBe(true);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: sourceAlbum.id } });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Merged 3 assets into Trip' }),
      { timeout: 5000 },
    );
    expect(router.url.pathname).toBe('/photos');
  });

  test('moves nothing when the album assets cannot be listed', async ({ api, logger }) => {
    const mergeSteps = steps();
    api.on({ searchAssets: serverError });

    const merged = await albumMergeManager.merge(sourceAlbum, mergeSteps);

    expect(merged).toBe(false);
    expect(mergeSteps.confirm).not.toHaveBeenCalled();
    expect(api.searchAssets).toHaveBeenCalled();
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
  });
});

import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import {
  getAssetIdsAlreadyInAlbum,
  moveAssetsToAlbumMutation,
  moveTimelineAssetsToAlbumMutation,
  type MoveNotice,
} from '#lib/queries/album-move.query.ts';
import { getAlbumInfoQuery } from '#lib/queries/album.query.ts';
import { executeMutation, queryClient } from '#lib/queries/client.ts';
import { albumMoveAnnouncerId } from '#lib/utils/album-move-announcer.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { BulkIdErrorReason, type AssetResponseDto, type BulkIdResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { init, register, waitLocale } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type MockInstance } from 'vitest';

const sourceAlbumId = 'source';
const targetAlbumId = 'target';
const otherAlbumId = 'other';

const succeeded = (id: string): BulkIdResponseDto => ({ id, success: true });
const failed = (id: string, error: BulkIdErrorReason): BulkIdResponseDto => ({ id, success: false, error });

const move = (assetIds: string[], notice?: MoveNotice) =>
  executeMutation(
    () => moveAssetsToAlbumMutation(notice),
    [{ id: sourceAlbumId, albumMoveAssetsDto: { targetAlbumId, assetIds } }],
  );

describe('moveAssetsToAlbumMutation', () => {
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
  });

  test('moves every asset with a single request', async ({ api, settle }) => {
    api.on({ moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-2')] }) });

    await move(['asset-1', 'asset-2']);
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbumId },
      body: { targetAlbumId, assetIds: ['asset-1', 'asset-2'] },
    });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.addAssetsToAlbum.calls).toHaveLength(0);
    expect(api.removeAssetFromAlbum.calls).toHaveLength(0);
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        description: 'Moved 2 assets to the album',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(warning).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith('AlbumRemoveAssets', {
      assetIds: ['asset-1', 'asset-2'],
      albumIds: [sourceAlbumId],
    });
  });

  test('opens the target album from the success toast', async ({ api, router, settle }) => {
    api.on({ moveAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await move(['asset-1']);
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    const [toast] = primary.mock.calls[0];
    await (toast as { button: { onclick: () => unknown } }).button.onclick();

    expect(router.url.pathname).toBe(`/albums/${targetAlbumId}`);
  });

  test('reports only the moved assets when some could not be moved', async ({ api, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({
        json: [
          succeeded('asset-1'),
          failed('asset-2', BulkIdErrorReason.NotFound),
          failed('asset-3', BulkIdErrorReason.NoPermission),
        ],
      }),
    });

    await move(['asset-1', 'asset-2', 'asset-3']);
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Moved 1 asset to the album' }),
      { timeout: 5000 },
    );
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 2 assets to the album');
    expect(emit).toHaveBeenCalledExactlyOnceWith('AlbumRemoveAssets', {
      assetIds: ['asset-1'],
      albumIds: [sourceAlbumId],
    });
  });

  test('does not report a move when nothing could be moved', async ({ api, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({
        json: [failed('asset-1', BulkIdErrorReason.NoPermission), failed('asset-2', BulkIdErrorReason.NotFound)],
      }),
    });

    await move(['asset-1', 'asset-2']);
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 2 assets to the album');
    expect(emit).not.toHaveBeenCalled();
  });

  test('shows one error and moves nothing when the request fails', async ({ api, logger, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }),
    });

    const results = await move(['asset-1', 'asset-2']);
    await settle();

    expect(results).toBeUndefined();
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
    expect(primary).not.toHaveBeenCalled();
    expect(warning).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  test('shows the move error when the server does not answer with JSON', async ({ api, logger, settle }) => {
    api.on({ moveAssetsToAlbum: () => ({ body: '<!doctype html><html></html>', contentType: 'text/html' }) });

    const results = await move(['asset-1']);
    await settle();

    expect(results).toBeUndefined();
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledExactlyOnceWith('Error moving assets to album');
    expect(primary).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  test('marks the cached source and target albums as stale after a move', async ({ api, settle }) => {
    for (const id of [sourceAlbumId, targetAlbumId, otherAlbumId]) {
      queryClient.setQueryData(getAlbumInfoQuery(id).queryKey, factory.album({ id }));
    }
    api.on({ moveAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await move(['asset-1']);
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    const isStale = (id: string) => queryClient.getQueryState(getAlbumInfoQuery(id).queryKey)?.isInvalidated;
    expect(isStale(sourceAlbumId)).toBe(true);
    expect(isStale(targetAlbumId)).toBe(true);
    expect(isStale(otherAlbumId)).toBe(false);
  });

  test('names the skipped assets after moving only the others', async ({ api, settle }) => {
    api.on({ moveAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await move(['asset-1'], { skippedCount: 2 });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbumId },
      body: { targetAlbumId, assetIds: ['asset-1'] },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        description: 'Moved 1 asset to the album. Skipped 2 that were already there.',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(warning).not.toHaveBeenCalled();
  });

  test('uses the singular for one skipped asset', async ({ api, settle }) => {
    api.on({ moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-2')] }) });

    await move(['asset-1', 'asset-2'], { skippedCount: 1 });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Moved 2 assets to the album. Skipped 1 that was already there.' }),
      { timeout: 5000 },
    );
  });

  test('reports a removal when every asset was already in the target', async ({ api, settle }) => {
    api.on({ moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-2')] }) });

    await move(['asset-1', 'asset-2'], { alreadyInAlbum: { ids: ['asset-1', 'asset-2'], name: 'Trip' } });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        description: 'Removed 2 assets from this album. They are still in Trip.',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith('AlbumRemoveAssets', {
      assetIds: ['asset-1', 'asset-2'],
      albumIds: [sourceAlbumId],
    });
  });

  test('reports the removal of one asset and the ones that failed', async ({ api, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), failed('asset-2', BulkIdErrorReason.NotFound)] }),
    });

    await move(['asset-1', 'asset-2'], { alreadyInAlbum: { ids: ['asset-1', 'asset-2'], name: 'Trip' } });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Removed 1 asset from this album. It is still in Trip.' }),
      { timeout: 5000 },
    );
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 1 asset to the album');
  });

  test('names the assets that only left this album when some were already in the target', async ({ api, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-2'), succeeded('asset-3')] }),
    });

    await move(['asset-1', 'asset-2', 'asset-3'], { alreadyInAlbum: { ids: ['asset-3'], name: 'Trip' } });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        title: 'Moved 2 assets to the album',
        description: 'Removed 1 asset from this album. It is still in Trip.',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(warning).not.toHaveBeenCalled();
  });

  test('keeps the skipped assets in the success toast when some others failed', async ({ api, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), failed('asset-2', BulkIdErrorReason.NotFound)] }),
    });

    await move(['asset-1', 'asset-2'], { skippedCount: 1, alreadyInAlbum: { ids: ['asset-3'], name: 'Trip' } });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Moved 1 asset to the album. Skipped 1 that was already there.' }),
      { timeout: 5000 },
    );
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 1 asset to the album');
  });

  test('names the skipped assets when none of the others could be moved', async ({ api, settle }) => {
    api.on({
      moveAssetsToAlbum: () => ({
        json: [failed('asset-1', BulkIdErrorReason.NotFound), failed('asset-2', BulkIdErrorReason.NoPermission)],
      }),
    });

    await move(['asset-1', 'asset-2'], { skippedCount: 1, alreadyInAlbum: { ids: ['asset-3'], name: 'Trip' } });
    await settle();

    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith({
      title: 'Could not move 2 assets to the album',
      description: 'Skipped 1 asset that was already there.',
    });
    expect(emit).not.toHaveBeenCalled();
  });
});

const searchResult = (items: AssetResponseDto[]) => ({
  json: {
    albums: { total: 0, count: 0, items: [], facets: [] },
    assets: { total: items.length, count: items.length, items, facets: [], nextPage: null, nextCursor: null },
  },
});

const inBothAlbums = (ids: string[]) => ({
  filter: { albumIds: { all: [sourceAlbumId, targetAlbumId] }, or: ids.map((id) => ({ id: { eq: id } })) },
  size: 1000,
});

describe('getAssetIdsAlreadyInAlbum', () => {
  test('asks only about the selected assets', async ({ api }) => {
    const asset = factory.asset({ id: 'asset-2' });
    api.on({
      searchAssets: () => searchResult([asset]),
    });

    const ids = await getAssetIdsAlreadyInAlbum(sourceAlbumId, targetAlbumId, ['asset-1', 'asset-2']);

    expect(ids).toEqual(new Set(['asset-2']));
    expect(api.searchAssets.calls).toHaveLength(1);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: inBothAlbums(['asset-1', 'asset-2']) });
  });

  test('splits a large selection into requests of at most 1000 assets', async ({ api }) => {
    const selection = Array.from({ length: 2001 }, (_, index) => `asset-${index}`);
    api.on({
      searchAssets: ({ body }) => {
        return searchResult([factory.asset({ id: body.filter?.or?.[0].id?.eq })]);
      },
    });

    const ids = await getAssetIdsAlreadyInAlbum(sourceAlbumId, targetAlbumId, selection);

    expect(ids).toEqual(new Set(['asset-0', 'asset-1000', 'asset-2000']));
    expect(api.searchAssets.calls).toHaveLength(3);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: inBothAlbums(selection.slice(0, 1000)) });
    expect(api.searchAssets).toHaveBeenCalledWith({ body: inBothAlbums(selection.slice(1000, 2000)) });
    expect(api.searchAssets).toHaveBeenCalledWith({ body: inBothAlbums(selection.slice(2000)) });
  });

  test('sends no request for an empty selection', async ({ api }) => {
    const ids = await getAssetIdsAlreadyInAlbum(sourceAlbumId, targetAlbumId, []);

    expect(ids.size).toBe(0);
    expect(api.searchAssets.calls).toHaveLength(0);
  });
});

const moveFromTimeline = (assetIds: string[], albumName = 'Trip') =>
  executeMutation(
    () => moveTimelineAssetsToAlbumMutation(albumName),
    [{ id: targetAlbumId, albumMoveFromTimelineDto: { assetIds } }],
  );

describe('moveTimelineAssetsToAlbumMutation', () => {
  let primary: MockInstance<typeof toastManager.primary>;
  let warning: MockInstance<typeof toastManager.warning>;
  let danger: MockInstance<typeof toastManager.danger>;
  let emit: MockInstance<typeof eventManager.emit>;

  beforeAll(async () => {
    await init({ fallbackLocale: 'en-US' });
    register('en-US', () => import('#i18n/en.json'));
    await waitLocale('en-US');
  });

  const announcement = () => document.querySelector(`#${albumMoveAnnouncerId}`)?.textContent;

  beforeEach(() => {
    document.querySelector(`#${albumMoveAnnouncerId}`)?.remove();
    primary = vi.spyOn(toastManager, 'primary');
    warning = vi.spyOn(toastManager, 'warning');
    danger = vi.spyOn(toastManager, 'danger');
    emit = vi.spyOn(eventManager, 'emit');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('adds and archives every asset with a single request', async ({ api, settle }) => {
    api.on({ moveTimelineAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-2')] }) });

    await moveFromTimeline(['asset-1', 'asset-2']);
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: targetAlbumId },
      body: { assetIds: ['asset-1', 'asset-2'] },
    });
    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(1);
    expect(api.addAssetsToAlbum.calls).toHaveLength(0);
    expect(api.updateAssets.calls).toHaveLength(0);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        title: 'Moved to Trip',
        description: "Moved 2 assets to Trip. They're archived, so Photos no longer shows them.",
        button: { label: 'View album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(warning).not.toHaveBeenCalled();
    await expect.poll(announcement).toBe("Moved 2 assets to Trip. They're archived, so Photos no longer shows them.");
    const announcer = document.querySelector(`#${albumMoveAnnouncerId}`);
    expect(announcer?.getAttribute('role')).toBe('status');
    expect(announcer?.getAttribute('aria-live')).toBe('polite');
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith('AlbumAddAssets', {
      assetIds: ['asset-1', 'asset-2'],
      albumIds: [targetAlbumId],
    });
    expect(emit).toHaveBeenCalledWith('AssetsArchive', ['asset-1', 'asset-2']);
  });

  test('uses the singular for one moved asset', async ({ api, settle }) => {
    api.on({ moveTimelineAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await moveFromTimeline(['asset-1']);
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: "Moved 1 asset to Trip. It's archived, so Photos no longer shows it." }),
      { timeout: 5000 },
    );
  });

  test('names an unnamed album in the success toast', async ({ api, settle }) => {
    api.on({ moveTimelineAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await moveFromTimeline(['asset-1'], '');
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Moved to Unnamed Album',
        description: "Moved 1 asset to Unnamed Album. It's archived, so Photos no longer shows it.",
      }),
      { timeout: 5000 },
    );
  });

  test('opens the album from the success toast', async ({ api, router, settle }) => {
    api.on({ moveTimelineAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await moveFromTimeline(['asset-1']);
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    const [toast] = primary.mock.calls[0];
    await (toast as { button: { onclick: () => unknown } }).button.onclick();

    expect(router.url.pathname).toBe(`/albums/${targetAlbumId}`);
  });

  test('reports only the moved assets when some could not be moved', async ({ api, settle }) => {
    api.on({
      moveTimelineAssetsToAlbum: () => ({
        json: [
          succeeded('asset-1'),
          failed('asset-2', BulkIdErrorReason.NoPermission),
          failed('asset-3', BulkIdErrorReason.NotFound),
        ],
      }),
    });

    await moveFromTimeline(['asset-1', 'asset-2', 'asset-3']);
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: "Moved 1 asset to Trip. It's archived, so Photos no longer shows it." }),
      { timeout: 5000 },
    );
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 2 assets to the album');
    expect(emit).toHaveBeenCalledWith('AlbumAddAssets', { assetIds: ['asset-1'], albumIds: [targetAlbumId] });
    expect(emit).toHaveBeenCalledWith('AssetsArchive', ['asset-1']);
    await expect
      .poll(announcement)
      .toBe("Moved 1 asset to Trip. It's archived, so Photos no longer shows it. Could not move 2 assets to the album");
  });

  test('archives nothing and reports the failure when nothing could be moved', async ({ api, settle }) => {
    api.on({
      moveTimelineAssetsToAlbum: () => ({
        json: [failed('asset-1', BulkIdErrorReason.NoPermission), failed('asset-2', BulkIdErrorReason.NotFound)],
      }),
    });

    await moveFromTimeline(['asset-1', 'asset-2']);
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 2 assets to the album');
    expect(emit).not.toHaveBeenCalled();
    await expect.poll(announcement).toBe('Could not move 2 assets to the album');
  });

  test('shows one error and archives nothing when the request fails', async ({ api, logger, settle }) => {
    api.on({
      moveTimelineAssetsToAlbum: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }),
    });

    const results = await moveFromTimeline(['asset-1', 'asset-2']);
    await settle();

    expect(results).toBeUndefined();
    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
    expect(primary).not.toHaveBeenCalled();
    expect(warning).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(announcement()).toBeUndefined();
  });

  test('marks only the target album as stale after a move', async ({ api, settle }) => {
    for (const id of [sourceAlbumId, targetAlbumId, otherAlbumId]) {
      queryClient.setQueryData(getAlbumInfoQuery(id).queryKey, factory.album({ id }));
    }
    api.on({ moveTimelineAssetsToAlbum: () => ({ json: [succeeded('asset-1')] }) });

    await moveFromTimeline(['asset-1']);
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    const isStale = (id: string) => queryClient.getQueryState(getAlbumInfoQuery(id).queryKey)?.isInvalidated;
    expect(isStale(targetAlbumId)).toBe(true);
    expect(isStale(sourceAlbumId)).toBe(false);
    expect(isStale(otherAlbumId)).toBe(false);
  });
});

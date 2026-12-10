import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import AssetMoveDuplicatesModal from '#lib/modals/AssetMoveDuplicatesModal.svelte';
import { moveAssetsToAlbum } from '#lib/services/album-move.service.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { BulkIdErrorReason, type BulkIdResponseDto } from '@immich/sdk';
import { modalManager, toastManager } from '@immich/ui';
import { init, register, waitLocale, type MessageFormatter } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type MockInstance } from 'vitest';

const sourceAlbum = factory.album({ albumName: 'Holiday' });
const targetAlbum = factory.album({ albumName: 'Trip' });
const assetIds = ['asset-1', 'asset-2', 'asset-3'];

const succeeded = (id: string): BulkIdResponseDto => ({ id, success: true });
const searchResult = (ids: string[]) => ({
  json: {
    albums: { total: 0, count: 0, items: [], facets: [] },
    assets: {
      total: ids.length,
      count: ids.length,
      items: ids.map((id) => factory.asset({ id })),
      facets: [],
      nextPage: null,
      nextCursor: null,
    },
  },
});

describe('moveAssetsToAlbum', () => {
  let $t: MessageFormatter;
  let show: MockInstance<typeof modalManager.show>;
  let primary: MockInstance<typeof toastManager.primary>;
  let danger: MockInstance<typeof toastManager.danger>;
  let warning: MockInstance<typeof toastManager.warning>;

  const answer = (...results: unknown[]) => {
    for (const result of results) {
      show.mockReturnValueOnce(Promise.resolve(result) as ReturnType<typeof modalManager.show>);
    }
  };

  beforeAll(async () => {
    await init({ fallbackLocale: 'en-US' });
    register('en-US', () => import('#i18n/en.json'));
    await waitLocale('en-US');
    $t = await getFormatter();
  });

  beforeEach(() => {
    show = vi.spyOn(modalManager, 'show');
    primary = vi.spyOn(toastManager, 'primary');
    danger = vi.spyOn(toastManager, 'danger');
    warning = vi.spyOn(toastManager, 'warning');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('moves every asset without asking when none is in the target yet', async ({ api, settle }) => {
    answer([targetAlbum]);
    api.on({
      searchAssets: () => searchResult([]),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(show).toHaveBeenCalledExactlyOnceWith(AlbumPickerModal, {
      title: 'Move to album',
      excludedAlbumIds: [sourceAlbum.id],
      multiple: false,
    });
    expect(api.searchAssets.calls).toHaveLength(1);
    expect(api.searchAssets).toHaveBeenCalledWith({
      body: {
        filter: {
          albumIds: { all: [sourceAlbum.id, targetAlbum.id] },
          or: assetIds.map((id) => ({ id: { eq: id } })),
        },
        size: 1000,
      },
    });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Moved 3 assets to the album' }),
      { timeout: 5000 },
    );
  });

  test('does nothing when the picker is closed', async ({ api }) => {
    answer(undefined);

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);

    expect(moved).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
    expect(api.searchAssets.calls).toHaveLength(0);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
  });

  test('asks once and moves only the others when the duplicates are skipped', async ({ api, settle }) => {
    answer([targetAlbum], 'skip');
    api.on({
      searchAssets: () => searchResult(['asset-2', 'other-asset']),
      moveAssetsToAlbum: () => ({ json: [succeeded('asset-1'), succeeded('asset-3')] }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(show).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenLastCalledWith(AssetMoveDuplicatesModal, {
      albumName: 'Trip',
      duplicateCount: 1,
      totalCount: 3,
    });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds: ['asset-1', 'asset-3'] },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Moved 2 assets to the album. Skipped 1 that was already there.' }),
      { timeout: 5000 },
    );
  });

  test('moves every asset when the person chooses to move all', async ({ api, settle }) => {
    answer([targetAlbum], 'all');
    api.on({
      searchAssets: () => searchResult(['asset-2']),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Moved 2 assets to the album',
        description: 'Removed 1 asset from this album. It is still in Trip.',
      }),
      { timeout: 5000 },
    );
  });

  test('moves nothing when the question is cancelled', async ({ api }) => {
    answer([targetAlbum], undefined);
    api.on({ searchAssets: () => searchResult(['asset-1']) });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);

    expect(moved).toBe(false);
    expect(show).toHaveBeenCalledTimes(2);
    expect(api.searchAssets).toHaveBeenCalled();
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(primary).not.toHaveBeenCalled();
  });

  test('removes the assets from the source when all were already in the target', async ({ api, settle }) => {
    answer([targetAlbum], 'all');
    api.on({
      searchAssets: () => searchResult(assetIds),
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(show).toHaveBeenLastCalledWith(AssetMoveDuplicatesModal, {
      albumName: 'Trip',
      duplicateCount: 3,
      totalCount: 3,
    });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Removed 3 assets from this album. They are still in Trip.' }),
      { timeout: 5000 },
    );
  });

  test('keeps the assets in both albums when the person chooses so', async ({ api }) => {
    answer([targetAlbum], undefined);
    api.on({ searchAssets: () => searchResult(assetIds) });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);

    expect(moved).toBe(false);
    expect(api.searchAssets).toHaveBeenCalled();
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
  });

  test('moves nothing and shows the move error when the check fails', async ({ api, logger }) => {
    answer([targetAlbum]);
    api.on({ searchAssets: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }) });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);

    expect(moved).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
    expect(api.searchAssets).toHaveBeenCalled();
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
  });

  test('reports no move when the server moved nothing', async ({ api, settle }) => {
    answer([targetAlbum]);
    api.on({
      searchAssets: () => searchResult([]),
      moveAssetsToAlbum: () => ({
        json: assetIds.map((id) => ({ id, success: false, error: BulkIdErrorReason.NotFound })),
      }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
  });

  test('reports a move when only some assets could be moved', async ({ api, settle }) => {
    answer([targetAlbum]);
    api.on({
      searchAssets: () => searchResult([]),
      moveAssetsToAlbum: () => ({
        json: [
          succeeded('asset-1'),
          { id: 'asset-2', success: false, error: BulkIdErrorReason.NotFound },
          { id: 'asset-3', success: false, error: BulkIdErrorReason.NotFound },
        ],
      }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
  });

  test('names the skipped assets when the others could not be moved', async ({ api, settle }) => {
    answer([targetAlbum], 'skip');
    api.on({
      searchAssets: () => searchResult(['asset-2']),
      moveAssetsToAlbum: () => ({
        json: [
          { id: 'asset-1', success: false, error: BulkIdErrorReason.NotFound },
          { id: 'asset-3', success: false, error: BulkIdErrorReason.NotFound },
        ],
      }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: sourceAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds: ['asset-1', 'asset-3'] },
    });
    expect(primary).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith({
      title: 'Could not move 2 assets to the album',
      description: 'Skipped 1 asset that was already there.',
    });
  });

  test('reports no move when the move request fails', async ({ api, logger, settle }) => {
    answer([targetAlbum]);
    api.on({
      searchAssets: () => searchResult([]),
      moveAssetsToAlbum: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }),
    });

    const moved = await moveAssetsToAlbum($t, sourceAlbum, assetIds);
    await settle();

    expect(moved).toBe(false);
    expect(api.moveAssetsToAlbum).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
  });
});

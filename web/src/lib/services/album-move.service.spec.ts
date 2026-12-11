import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import AssetMoveDuplicatesModal from '#lib/modals/AssetMoveDuplicatesModal.svelte';
import { queryClient } from '#lib/queries/client.ts';
import {
  getTimelineMoveToAlbumAction,
  moveAssetsToAlbum,
  moveTimelineAssetsToAlbum,
} from '#lib/services/album-move.service.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { BulkIdErrorReason, type BulkIdResponseDto } from '@immich/sdk';
import { modalManager, toastManager, type ActionItem } from '@immich/ui';
import { init, register, waitLocale, type MessageFormatter } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type MockInstance } from 'vitest';

const sourceAlbum = factory.album({ albumName: 'Holiday', assetCount: 10 });
const targetAlbum = factory.album({ albumName: 'Trip' });
const assetIds = ['asset-1', 'asset-2', 'asset-3'];

const succeeded = (id: string): BulkIdResponseDto => ({ id, success: true });
const searchResult = (ids: string[]) => ({
  json: {
    assets: { count: ids.length, items: ids.map((id) => factory.asset({ id })), nextPage: null, nextCursor: null },
  },
});

describe('moveAssetsToAlbum', () => {
  let $t: MessageFormatter;
  let show: MockInstance<typeof modalManager.show>;
  let primary: MockInstance<typeof toastManager.primary>;
  let danger: MockInstance<typeof toastManager.danger>;
  let warning: MockInstance<typeof toastManager.warning>;
  let showDialog: MockInstance<typeof modalManager.showDialog>;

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
    showDialog = vi.spyOn(modalManager, 'showDialog');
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
    expect(showDialog).not.toHaveBeenCalled();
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
  describe('when the selection does not fit the album', () => {
    const confirm = (confirmed: boolean) =>
      showDialog.mockReturnValueOnce(Promise.resolve(confirmed) as ReturnType<typeof modalManager.showDialog>);

    test('moves nothing and names both counts when more assets are selected than the album has', async ({ api }) => {
      const album = factory.album({ albumName: 'Holiday', assetCount: 2 });

      const moved = await moveAssetsToAlbum($t, album, assetIds);

      expect(moved).toBe(false);
      expect(warning).toHaveBeenCalledExactlyOnceWith({
        title: 'Nothing was moved',
        description: '3 assets are selected, but this album has 2. Clear the selection and select the assets again.',
      });
      expect(showDialog).not.toHaveBeenCalled();
      expect(show).not.toHaveBeenCalled();
      expect(api.searchAssets.calls).toHaveLength(0);
      expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    });

    test('names a large selection with grouped digits', async () => {
      const album = factory.album({ albumName: 'Holiday', assetCount: 1248 });
      const ids = Array.from({ length: 4120 }, (_, index) => `asset-${index}`);

      await expect(moveAssetsToAlbum($t, album, ids)).resolves.toBe(false);

      expect(warning).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          description:
            '4,120 assets are selected, but this album has 1,248. Clear the selection and select the assets again.',
        }),
      );
    });

    test('asks again with the exact number when every asset of the album is selected', async ({ api }) => {
      const album = factory.album({ albumName: 'Holiday', assetCount: 3 });
      confirm(false);

      const moved = await moveAssetsToAlbum($t, album, assetIds);

      expect(moved).toBe(false);
      expect(showDialog).toHaveBeenCalledExactlyOnceWith({
        title: 'Move all 3 assets out of Holiday?',
        prompt: 'Every asset in this album is selected. Moving them leaves Holiday empty.',
        confirmText: 'Move 3 assets',
      });
      expect(show).not.toHaveBeenCalled();
      expect(warning).not.toHaveBeenCalled();
      expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    });

    test('moves the whole album after the second confirmation', async ({ api, settle }) => {
      const album = factory.album({ albumName: 'Holiday', assetCount: 2 });
      const ids = ['asset-1', 'asset-2'];
      confirm(true);
      answer([targetAlbum]);
      api.on({
        searchAssets: () => searchResult([]),
        moveAssetsToAlbum: () => ({ json: ids.map((id) => succeeded(id)) }),
      });

      const moved = await moveAssetsToAlbum($t, album, ids);
      await settle();

      expect(moved).toBe(true);
      expect(showDialog).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Move all 2 assets out of Holiday?', confirmText: 'Move 2 assets' }),
      );
      expect(show).toHaveBeenCalledExactlyOnceWith(AlbumPickerModal, expect.anything());
      expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
        params: { id: album.id },
        body: { targetAlbumId: targetAlbum.id, assetIds: ids },
      });
    });

    test('does not ask again when the only asset of the album is selected', async () => {
      const album = factory.album({ albumName: 'Holiday', assetCount: 1 });
      answer(undefined);

      await expect(moveAssetsToAlbum($t, album, ['asset-1'])).resolves.toBe(false);

      expect(showDialog).not.toHaveBeenCalled();
      expect(warning).not.toHaveBeenCalled();
      expect(show).toHaveBeenCalledTimes(1);
    });

    test('does not ask again when one asset of the album is left out', async () => {
      const album = factory.album({ albumName: 'Holiday', assetCount: 4 });
      answer(undefined);

      await expect(moveAssetsToAlbum($t, album, assetIds)).resolves.toBe(false);

      expect(showDialog).not.toHaveBeenCalled();
      expect(warning).not.toHaveBeenCalled();
      expect(show).toHaveBeenCalledTimes(1);
    });
  });
});

describe('moveTimelineAssetsToAlbum', () => {
  let $t: MessageFormatter;
  let show: MockInstance<typeof modalManager.show>;
  let primary: MockInstance<typeof toastManager.primary>;
  let danger: MockInstance<typeof toastManager.danger>;
  let warning: MockInstance<typeof toastManager.warning>;

  const answer = (result: unknown) => {
    show.mockReturnValueOnce(Promise.resolve(result) as ReturnType<typeof modalManager.show>);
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

  test('picks one album, any album, and moves every asset with one request', async ({ api, settle }) => {
    answer([targetAlbum]);
    api.on({ moveTimelineAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }) });

    const moved = await moveTimelineAssetsToAlbum($t, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(show).toHaveBeenCalledExactlyOnceWith(AlbumPickerModal, { title: 'Move to album', multiple: false });
    expect(api.searchAssets.calls).toHaveLength(0);
    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: targetAlbum.id },
      body: { assetIds },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Moved to Trip',
        description: "Moved 3 assets to Trip. They're archived, so Photos no longer shows them.",
      }),
      { timeout: 5000 },
    );
  });

  test('does nothing when the picker is closed', async ({ api }) => {
    answer(undefined);

    const moved = await moveTimelineAssetsToAlbum($t, assetIds);

    expect(moved).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(0);
  });

  test('reports a move when only some assets could be moved', async ({ api, settle }) => {
    answer([targetAlbum]);
    api.on({
      moveTimelineAssetsToAlbum: () => ({
        json: [
          succeeded('asset-1'),
          { id: 'asset-2', success: false, error: BulkIdErrorReason.NoPermission },
          { id: 'asset-3', success: false, error: BulkIdErrorReason.NotFound },
        ],
      }),
    });

    const moved = await moveTimelineAssetsToAlbum($t, assetIds);
    await settle();

    expect(moved).toBe(true);
    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(warning).toHaveBeenCalledExactlyOnceWith('Could not move 2 assets to the album');
  });

  test('reports no move when the server moved nothing', async ({ api, settle }) => {
    answer([targetAlbum]);
    api.on({
      moveTimelineAssetsToAlbum: () => ({
        json: assetIds.map((id) => ({ id, success: false, error: BulkIdErrorReason.NoPermission })),
      }),
    });

    const moved = await moveTimelineAssetsToAlbum($t, assetIds);
    await settle();

    expect(moved).toBe(false);
    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
  });

  test('reports no move when the request fails', async ({ api, logger, settle }) => {
    answer([targetAlbum]);
    api.on({
      moveTimelineAssetsToAlbum: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }),
    });

    const moved = await moveTimelineAssetsToAlbum($t, assetIds);
    await settle();

    expect(moved).toBe(false);
    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(/handleError/);
    expect(danger).toHaveBeenCalledTimes(1);
  });
});

describe('getTimelineMoveToAlbumAction', () => {
  const user = factory.user();
  let $t: MessageFormatter;
  let show: MockInstance<typeof modalManager.show>;

  beforeAll(async () => {
    await init({ fallbackLocale: 'en-US' });
    register('en-US', () => import('#i18n/en.json'));
    await waitLocale('en-US');
    $t = await getFormatter();
  });

  beforeEach(() => {
    authManager.setUser(user);
    authManager.setPreferences(factory.preferences());
    show = vi.spyOn(modalManager, 'show');
    vi.spyOn(toastManager, 'primary');
  });

  afterEach(() => {
    assetMultiSelectManager.clear();
    queryClient.clear();
    vi.restoreAllMocks();
  });

  const runAction = (action: ActionItem) => action.onAction?.({ action, event: new MouseEvent('click') });

  test("is offered only when every selected asset is the user's own", () => {
    const action = getTimelineMoveToAlbumAction($t);

    assetMultiSelectManager.selectAsset(factory.timelineAsset({ ownerId: user.id }));
    expect(action.title).toBe('Move to album');
    expect(action.$if?.()).toBe(true);

    assetMultiSelectManager.selectAsset(factory.timelineAsset({ ownerId: 'partner' }));
    expect(action.$if?.()).toBe(false);
  });

  test('moves the current selection and clears it after a move', async ({ api, settle }) => {
    const selected = [factory.timelineAsset({ ownerId: user.id }), factory.timelineAsset({ ownerId: user.id })];
    assetMultiSelectManager.selectAssets(selected);
    show.mockReturnValueOnce(Promise.resolve([targetAlbum]) as ReturnType<typeof modalManager.show>);
    api.on({ moveTimelineAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => succeeded(id)) }) });

    await runAction(getTimelineMoveToAlbumAction($t));
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: targetAlbum.id },
      body: { assetIds: selected.map(({ id }) => id) },
    });
    expect(assetMultiSelectManager.selectionActive).toBe(false);
  });

  test('keeps the selection when the picker is closed', async ({ api }) => {
    assetMultiSelectManager.selectAsset(factory.timelineAsset({ ownerId: user.id }));
    show.mockReturnValueOnce(Promise.resolve(undefined) as ReturnType<typeof modalManager.show>);

    await runAction(getTimelineMoveToAlbumAction($t));

    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(0);
    expect(assetMultiSelectManager.selectionActive).toBe(true);
  });
});

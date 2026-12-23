import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import AssetMoveDuplicatesModal from '#lib/modals/AssetMoveDuplicatesModal.svelte';
import { queryClient } from '#lib/queries/client.ts';
import {
  getTimelineMoveToAlbumAction,
  getViewerMoveToAlbumAction,
  moveAssetsToAlbum,
  moveTimelineAssetsToAlbum,
} from '#lib/services/album-move.service.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { setPage } from '#test/unit/mocks/app-state.svelte.ts';
import { AssetVisibility, BulkIdErrorReason, type AssetResponseDto, type BulkIdResponseDto } from '@immich/sdk';
import { modalManager, toastManager, type ActionItem } from '@immich/ui';
import { mdiTransferRight } from '@mdi/js';
import { init, register, waitLocale, type MessageFormatter } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type Mock, type MockInstance } from 'vitest';
import type { RouteId } from '$app/types';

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

describe('getViewerMoveToAlbumAction', () => {
  const user = factory.user();
  const partner = factory.user();
  const photosRoute: RouteId = '/(user)/photos/[[assetId=id]]';
  const ownAlbum = factory.album({
    albumName: 'Holiday',
    assetCount: 4,
    albumUsers: factory.albumUsers({ owner: user, editors: [partner] }),
  });
  const partnerAlbum = factory.album({
    albumName: 'Shared',
    assetCount: 4,
    albumUsers: factory.albumUsers({ owner: partner, editors: [user] }),
  });
  const viewedAlbum = factory.album({
    albumName: 'Viewed',
    assetCount: 4,
    albumUsers: factory.albumUsers({ owner: partner, viewers: [user] }),
  });
  let $t: MessageFormatter;
  let show: MockInstance<typeof modalManager.show>;
  let primary: MockInstance<typeof toastManager.primary>;
  let onAssetLeave: Mock<(event: { asset: AssetResponseDto; reason: string }) => void>;
  let onAlbumRemoveAssets: Mock<(event: { assetIds: string[]; albumIds: string[] }) => void>;
  let unsubscribes: Array<() => void>;

  const signIn = () => {
    authManager.setUser(user);
    authManager.setPreferences(factory.preferences());
  };
  const openOn = (id: RouteId | null) => setPage({ route: { id } });
  const answer = (result: unknown) => {
    show.mockReturnValueOnce(Promise.resolve(result) as ReturnType<typeof modalManager.show>);
  };
  const runAction = (action: ActionItem) => action.onAction?.({ action, event: new MouseEvent('click') });

  beforeAll(async () => {
    await init({ fallbackLocale: 'en-US' });
    register('en-US', () => import('#i18n/en.json'));
    await waitLocale('en-US');
    $t = await getFormatter();
  });

  beforeEach(() => {
    show = vi.spyOn(modalManager, 'show');
    primary = vi.spyOn(toastManager, 'primary');
    onAssetLeave = vi.fn<(event: { asset: AssetResponseDto; reason: string }) => void>();
    onAlbumRemoveAssets = vi.fn<(event: { assetIds: string[]; albumIds: string[] }) => void>();
    unsubscribes = [
      assetViewerManager.on({ AssetLeave: onAssetLeave }),
      eventManager.on({ AlbumRemoveAssets: onAlbumRemoveAssets }),
    ];
  });

  afterEach(() => {
    for (const unsubscribe of unsubscribes) {
      unsubscribe();
    }
    queryClient.clear();
    vi.restoreAllMocks();
  });

  test("is offered on Photos for the user's own asset, with the feature's name and icon", () => {
    signIn();
    openOn(photosRoute);

    const action = getViewerMoveToAlbumAction($t, factory.asset({ ownerId: user.id }));

    expect(action.title).toBe('Move to album');
    expect(action.icon).toBe(mdiTransferRight);
    expect(action.$if?.()).toBe(true);
  });

  test("is not offered on Photos for a partner's asset", () => {
    signIn();
    openOn(photosRoute);

    expect(getViewerMoveToAlbumAction($t, factory.asset({ ownerId: partner.id })).$if?.()).toBe(false);
  });

  test('is not offered on Photos for an asset that is archived, locked or in the trash', () => {
    signIn();
    openOn(photosRoute);
    const notOnTimeline = [
      factory.asset({ ownerId: user.id, visibility: AssetVisibility.Archive }),
      factory.asset({ ownerId: user.id, visibility: AssetVisibility.Locked }),
      factory.asset({ ownerId: user.id, isTrashed: true }),
    ];

    expect(notOnTimeline.map((asset) => getViewerMoveToAlbumAction($t, asset).$if?.())).toEqual([false, false, false]);
  });

  test("is not offered for the user's own asset outside Photos and albums", () => {
    signIn();
    const asset = factory.asset({ ownerId: user.id });
    const otherRoutes: Array<RouteId | null> = [
      null,
      '/(user)/favorites/[[photos=photos]]/[[assetId=id]]',
      '/(user)/archive/[[photos=photos]]/[[assetId=id]]',
      '/(user)/search/[[photos=photos]]/[[assetId=id]]',
      '/(user)/people/[personId]/[[photos=photos]]/[[assetId=id]]',
      '/(user)/partners/[userId]/[[photos=photos]]/[[assetId=id]]',
    ];

    const offered = otherRoutes.map((routeId) => {
      openOn(routeId);
      return getViewerMoveToAlbumAction($t, asset).$if?.();
    });

    expect(offered).toEqual(otherRoutes.map(() => false));
  });

  test('is offered in an album to its owner and editors, not to a viewer', () => {
    signIn();
    openOn('/(user)/albums/[albumId=id]/[[photos=photos]]/[[assetId=id]]');
    const own = factory.asset({ ownerId: user.id });
    const foreign = factory.asset({ ownerId: partner.id });

    expect(getViewerMoveToAlbumAction($t, foreign, ownAlbum).$if?.()).toBe(true);
    expect(getViewerMoveToAlbumAction($t, foreign, partnerAlbum).$if?.()).toBe(true);
    expect(getViewerMoveToAlbumAction($t, own, viewedAlbum).$if?.()).toBe(false);
  });

  test('is not offered to a visitor who is not signed in', () => {
    openOn(photosRoute);
    const asset = factory.asset({ ownerId: user.id });

    expect(getViewerMoveToAlbumAction($t, asset).$if?.()).toBe(false);
    expect(getViewerMoveToAlbumAction($t, asset, ownAlbum).$if?.()).toBe(false);
  });

  test('moves the open asset from Photos, archives it and tells the viewer it left', async ({ api, settle }) => {
    signIn();
    openOn(photosRoute);
    const asset = factory.asset({ ownerId: user.id });
    answer([targetAlbum]);
    api.on({ moveTimelineAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => succeeded(id)) }) });

    await runAction(getViewerMoveToAlbumAction($t, asset));
    await settle();

    expect(show).toHaveBeenCalledExactlyOnceWith(AlbumPickerModal, { title: 'Move to album', multiple: false });
    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: targetAlbum.id },
      body: { assetIds: [asset.id] },
    });
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Moved to Trip',
        description: "Moved 1 asset to Trip. It's archived, so Photos no longer shows it.",
      }),
      { timeout: 5000 },
    );
    expect(onAssetLeave).toHaveBeenCalledExactlyOnceWith({ asset, reason: 'archive' });
  });

  test('leaves the viewer alone when it shows another asset by the time the move is done', async ({ api, settle }) => {
    signIn();
    openOn(photosRoute);
    const asset = factory.asset({ ownerId: user.id });
    const shownAsset = factory.asset({ ownerId: user.id });
    answer([targetAlbum]);
    api.on({ moveTimelineAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => succeeded(id)) }) });

    await runAction(getViewerMoveToAlbumAction($t, asset, undefined, () => shownAsset));
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: targetAlbum.id },
      body: { assetIds: [asset.id] },
    });
    expect(onAssetLeave).not.toHaveBeenCalled();
  });

  test('keeps the viewer on the asset when the picker is closed on Photos', async ({ api }) => {
    signIn();
    openOn(photosRoute);
    answer(undefined);

    await runAction(getViewerMoveToAlbumAction($t, factory.asset({ ownerId: user.id })));

    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(0);
    expect(onAssetLeave).not.toHaveBeenCalled();
  });

  test('keeps the viewer on the asset when the server moved nothing on Photos', async ({ api, settle }) => {
    signIn();
    openOn(photosRoute);
    const asset = factory.asset({ ownerId: user.id });
    answer([targetAlbum]);
    api.on({
      moveTimelineAssetsToAlbum: () => ({
        json: [{ id: asset.id, success: false, error: BulkIdErrorReason.NoPermission }],
      }),
    });

    await runAction(getViewerMoveToAlbumAction($t, asset));
    await settle();

    expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalled();
    expect(primary).not.toHaveBeenCalled();
    expect(onAssetLeave).not.toHaveBeenCalled();
  });

  test('moves the open asset out of the album it is viewed in, the way Remove from album leaves it', async ({
    api,
    settle,
  }) => {
    signIn();
    const asset = factory.asset({ ownerId: user.id });
    answer([targetAlbum]);
    api.on({
      searchAssets: () => searchResult([]),
      moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => succeeded(id)) }),
    });

    await runAction(getViewerMoveToAlbumAction($t, asset, ownAlbum));
    await settle();

    expect(show).toHaveBeenCalledExactlyOnceWith(AlbumPickerModal, {
      title: 'Move to album',
      excludedAlbumIds: [ownAlbum.id],
      multiple: false,
    });
    expect(api.searchAssets).toHaveBeenCalledWith({
      body: {
        filter: { albumIds: { all: [ownAlbum.id, targetAlbum.id] }, or: [{ id: { eq: asset.id } }] },
        size: 1000,
      },
    });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(1);
    expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: ownAlbum.id },
      body: { targetAlbumId: targetAlbum.id, assetIds: [asset.id] },
    });
    expect(api.moveTimelineAssetsToAlbum.calls).toHaveLength(0);
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Moved 1 asset to the album' }),
      { timeout: 5000 },
    );
    expect(onAlbumRemoveAssets).toHaveBeenCalledExactlyOnceWith({ assetIds: [asset.id], albumIds: [ownAlbum.id] });
    expect(onAssetLeave).not.toHaveBeenCalled();
  });

  test('asks about the open asset when the other album already has it', async ({ api, settle }) => {
    signIn();
    const asset = factory.asset({ ownerId: user.id });
    answer([targetAlbum]);
    answer(undefined);
    api.on({ searchAssets: () => searchResult([asset.id]) });

    await runAction(getViewerMoveToAlbumAction($t, asset, ownAlbum));
    await settle();

    expect(api.searchAssets).toHaveBeenCalled();
    expect(show).toHaveBeenLastCalledWith(AssetMoveDuplicatesModal, {
      albumName: 'Trip',
      duplicateCount: 1,
      totalCount: 1,
    });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(onAlbumRemoveAssets).not.toHaveBeenCalled();
    expect(onAssetLeave).not.toHaveBeenCalled();
  });

  test('keeps the viewer on the asset when the picker is closed in an album', async ({ api }) => {
    signIn();
    answer(undefined);

    await runAction(getViewerMoveToAlbumAction($t, factory.asset({ ownerId: user.id }), ownAlbum));

    expect(api.searchAssets.calls).toHaveLength(0);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(onAlbumRemoveAssets).not.toHaveBeenCalled();
    expect(onAssetLeave).not.toHaveBeenCalled();
  });
});

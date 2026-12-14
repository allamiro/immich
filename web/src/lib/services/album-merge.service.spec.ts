import { eventManager } from '#lib/managers/event-manager.svelte.ts';
import AlbumMergeConfirmModal from '#lib/modals/AlbumMergeConfirmModal.svelte';
import AlbumPickerModal from '#lib/modals/AlbumPickerModal.svelte';
import { getMergeAlbumAction, mergeAlbum } from '#lib/services/album-merge.service.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { resetPage, setPage } from '#test/unit/mocks/app-state.svelte.ts';
import type { MockRouter } from '#test/unit/mocks/router.ts';
import type { BulkIdResponseDto } from '@immich/sdk';
import { modalManager, toastManager } from '@immich/ui';
import { init, register, waitLocale, type MessageFormatter } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type MockInstance } from 'vitest';

const sourceAlbum = factory.album({ albumName: 'Holiday', assetCount: 3 });
const targetAlbum = factory.album({ albumName: 'Trip' });
const assetIds = ['asset-1', 'asset-2', 'asset-3'];

const succeeded = (id: string): BulkIdResponseDto => ({ id, success: true });
const albumAssets = () => ({
  json: {
    albums: { total: 0, count: 0, items: [], facets: [] },
    assets: {
      total: assetIds.length,
      count: assetIds.length,
      items: assetIds.map((id) => factory.asset({ id })),
      facets: [],
      nextPage: null,
      nextCursor: null,
    },
  },
});

const listBody = { filter: { albumIds: { any: [sourceAlbum.id] } }, size: 1000, cursor: undefined };
const sourcePath = `/albums/${sourceAlbum.id}`;
const onSource = { albumId: sourceAlbum.id };

const visit = async (router: MockRouter, path: string, params: Record<string, string>) => {
  await router.goto(path, params);
  setPage({ url: router.url, params });
};

describe('mergeAlbum', () => {
  let $t: MessageFormatter;
  let show: MockInstance<typeof modalManager.show>;
  let primary: MockInstance<typeof toastManager.primary>;
  let warning: MockInstance<typeof toastManager.warning>;
  let emit: MockInstance<typeof eventManager.emit>;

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
    warning = vi.spyOn(toastManager, 'warning');
    emit = vi.spyOn(eventManager, 'emit');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetPage();
  });

  test('moves every asset, deletes the empty source album and opens the target', async ({ api, router, settle }) => {
    await visit(router, sourcePath, onSource);
    answer([targetAlbum], true);
    api.on({
      searchAssets: albumAssets,
      moveAssetsToAlbum: () => ({ json: assetIds.map((id) => succeeded(id)) }),
      deleteAlbumIfEmpty: () => ({ status: 204 }),
    });

    const merged = await mergeAlbum($t, sourceAlbum);
    await settle();

    expect(merged).toBe(true);
    expect(show).toHaveBeenNthCalledWith(1, AlbumPickerModal, {
      title: 'Merge into another album',
      excludedAlbumIds: [sourceAlbum.id],
      multiple: false,
    });
    expect(show).toHaveBeenNthCalledWith(2, AlbumMergeConfirmModal, {
      sourceName: 'Holiday',
      targetName: 'Trip',
      assetCount: 3,
    });
    expect(api.searchAssets.calls).toHaveLength(1);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody });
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
  });

  test('does nothing when the picker is closed', async ({ api }) => {
    answer(undefined);

    const merged = await mergeAlbum($t, sourceAlbum);

    expect(merged).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
    expect(api.searchAssets.calls).toHaveLength(0);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
  });

  test('moves and deletes nothing when the confirmation is cancelled', async ({ api }) => {
    answer([targetAlbum], false);
    api.on({ searchAssets: albumAssets });

    const merged = await mergeAlbum($t, sourceAlbum);

    expect(merged).toBe(false);
    expect(show).toHaveBeenCalledTimes(2);
    expect(api.searchAssets).toHaveBeenCalledWith({ body: listBody });
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
    expect(api.deleteAlbumIfEmpty.calls).toHaveLength(0);
  });

  test('names an unnamed album in the confirmation', async ({ api }) => {
    answer([factory.album({ id: targetAlbum.id, albumName: '' })], undefined);
    api.on({ searchAssets: albumAssets });

    await mergeAlbum($t, factory.album({ id: sourceAlbum.id, albumName: '' }));

    expect(api.searchAssets).toHaveBeenCalled();
    expect(show).toHaveBeenLastCalledWith(AlbumMergeConfirmModal, {
      sourceName: 'Unnamed Album',
      targetName: 'Unnamed Album',
      assetCount: 3,
    });
  });

  test('does not start a second merge of the same album while one is running', async ({ api, settle }) => {
    const picker = Promise.withResolvers<undefined>();
    show.mockReturnValueOnce(picker.promise as ReturnType<typeof modalManager.show>);

    const first = mergeAlbum($t, sourceAlbum);
    const second = await mergeAlbum($t, sourceAlbum);

    expect(second).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);

    picker.resolve(undefined);
    expect(await first).toBe(false);
    await settle();

    answer(undefined);
    expect(await mergeAlbum($t, sourceAlbum)).toBe(false);
    expect(show).toHaveBeenCalledTimes(2);
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
  });

  test('lets another album merge while one is running', async ({ api, settle }) => {
    const otherAlbum = factory.album({ albumName: 'Weekend', assetCount: 1 });
    const picker = Promise.withResolvers<undefined>();
    show.mockReturnValueOnce(picker.promise as ReturnType<typeof modalManager.show>);
    answer(undefined);

    const first = mergeAlbum($t, sourceAlbum);
    const second = await mergeAlbum($t, otherAlbum);

    expect(second).toBe(false);
    expect(show).toHaveBeenCalledTimes(2);
    expect(show).toHaveBeenLastCalledWith(AlbumPickerModal, {
      title: 'Merge into another album',
      excludedAlbumIds: [otherAlbum.id],
      multiple: false,
    });

    picker.resolve(undefined);
    expect(await first).toBe(false);
    await settle();
    expect(api.moveAssetsToAlbum.calls).toHaveLength(0);
  });
});

describe('getMergeAlbumAction', () => {
  let $t: MessageFormatter;

  beforeAll(async () => {
    $t = await getFormatter();
  });

  const isOffered = (album: ReturnType<typeof factory.album>, isOwned = true) =>
    getMergeAlbumAction($t, album, isOwned).$if?.() ?? true;

  test('is offered for an album the user owns that is not shared and has assets', () => {
    expect(isOffered(factory.album({ assetCount: 2, shared: false }))).toBe(true);
  });

  test('is not offered for an album of another user', () => {
    expect(isOffered(factory.album({ assetCount: 2, shared: false }), false)).toBe(false);
  });

  test('is not offered for a shared album', () => {
    expect(isOffered(factory.album({ assetCount: 2, shared: true }))).toBe(false);
  });

  test('is not offered for an empty album', () => {
    expect(isOffered(factory.album({ assetCount: 0, shared: false }))).toBe(false);
  });
});

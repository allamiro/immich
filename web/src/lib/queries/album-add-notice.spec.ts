import { addAssetsToAlbumsMutation } from '#lib/queries/album.query.ts';
import { executeMutation, queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { BulkIdErrorReason, type BulkIdResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import { init, register, waitLocale } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, vi, type MockInstance } from 'vitest';

const album = factory.album({ albumName: 'Trip' });

const added = (id: string): BulkIdResponseDto => ({ id, success: true });
const duplicate = (id: string): BulkIdResponseDto => ({ id, success: false, error: BulkIdErrorReason.Duplicate });
const denied = (id: string): BulkIdResponseDto => ({ id, success: false, error: BulkIdErrorReason.NoPermission });

const add = (assetIds: string[]) => executeMutation(addAssetsToAlbumsMutation, { albumIds: [album.id], assetIds });

describe('adding assets that are already in the album', () => {
  let primary: MockInstance<typeof toastManager.primary>;
  let info: MockInstance<typeof toastManager.info>;
  let danger: MockInstance<typeof toastManager.danger>;

  beforeAll(async () => {
    await init({ fallbackLocale: 'en-US' });
    register('en-US', () => import('#i18n/en.json'));
    await waitLocale('en-US');
  });

  beforeEach(() => {
    primary = vi.spyOn(toastManager, 'primary');
    info = vi.spyOn(toastManager, 'info');
    danger = vi.spyOn(toastManager, 'danger');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    queryClient.clear();
  });

  test('says the album already had every asset instead of reporting success', async ({ api, settle }) => {
    queryClient.setQueryData(QueryKeys.albums(), [factory.album(), album]);
    api.on({ addAssetsToAlbum: () => ({ json: [duplicate('asset-1'), duplicate('asset-2')] }) });

    await add(['asset-1', 'asset-2']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalledWith({
      params: { id: album.id },
      body: { ids: ['asset-1', 'asset-2'] },
    });
    expect(api.getAlbumInfo.calls).toHaveLength(0);
    expect(info).toHaveBeenCalledExactlyOnceWith(
      {
        title: 'Already in Trip',
        description: 'All 2 assets were already there, so nothing changed.',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(primary).not.toHaveBeenCalled();
  });

  test('looks the album name up when it is not cached', async ({ api, settle }) => {
    api.on({
      addAssetsToAlbum: () => ({ json: [duplicate('asset-1')] }),
      getAlbumInfo: () => ({ json: album }),
    });

    await add(['asset-1']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(api.getAlbumInfo).toHaveBeenCalledWith(expect.objectContaining({ params: { id: album.id } }));
    expect(info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        title: 'Already in Trip',
        description: 'The asset was already there, so nothing changed.',
      }),
      { timeout: 5000 },
    );
    expect(primary).not.toHaveBeenCalled();
  });

  test('uses the cached album when the album list is not cached', async ({ api, settle }) => {
    queryClient.setQueryData(QueryKeys.album({ id: album.id }), album);
    api.on({ addAssetsToAlbum: () => ({ json: [duplicate('asset-1')] }) });

    await add(['asset-1']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(api.getAlbumInfo.calls).toHaveLength(0);
    expect(info).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Already in Trip' }), {
      timeout: 5000,
    });
  });

  test("falls back to upstream's message when the album name cannot be loaded", async ({ api, settle }) => {
    api.on({
      addAssetsToAlbum: () => ({ json: [duplicate('asset-1')] }),
      getAlbumInfo: () => ({ status: 404, json: { message: 'Not found', statusCode: 404 } }),
    });

    await add(['asset-1']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(api.getAlbumInfo).toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Asset was already part of the album' }),
      { timeout: 5000 },
    );
  });

  test('counts the added assets and the ones already there', async ({ api, router, settle }) => {
    api.on({ addAssetsToAlbum: () => ({ json: [added('asset-1'), duplicate('asset-2'), duplicate('asset-3')] }) });

    await add(['asset-1', 'asset-2', 'asset-3']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      {
        description: 'Added 1 asset to the album. 2 were already there.',
        button: { label: 'View Album', onclick: expect.any(Function) },
      },
      { timeout: 5000 },
    );
    expect(info).not.toHaveBeenCalled();

    const [toast] = primary.mock.calls[0];
    await (toast as { button: { onclick: () => unknown } }).button.onclick();
    expect(router.url.pathname).toBe(`/albums/${album.id}`);
  });

  test('uses the singular for one asset already there', async ({ api, settle }) => {
    api.on({ addAssetsToAlbum: () => ({ json: [added('asset-1'), added('asset-2'), duplicate('asset-3')] }) });

    await add(['asset-1', 'asset-2', 'asset-3']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Added 2 assets to the album. 1 was already there.' }),
      { timeout: 5000 },
    );
  });

  test("keeps upstream's message when an asset could not be added", async ({ api, settle }) => {
    api.on({ addAssetsToAlbum: () => ({ json: [added('asset-1'), duplicate('asset-2'), denied('asset-3')] }) });

    await add(['asset-1', 'asset-2', 'asset-3']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Added 1 out of 3 assets to the album' }),
      { timeout: 5000 },
    );
    expect(info).not.toHaveBeenCalled();
  });

  test("keeps upstream's message when nothing could be added", async ({ api, settle }) => {
    api.on({ addAssetsToAlbum: () => ({ json: [duplicate('asset-1'), denied('asset-2')] }) });

    await add(['asset-1', 'asset-2']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(danger).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Assets cannot be added to the album' }),
      { timeout: 5000 },
    );
    expect(info).not.toHaveBeenCalled();
  });

  test("keeps upstream's message when every asset was added", async ({ api, settle }) => {
    api.on({ addAssetsToAlbum: () => ({ json: [added('asset-1'), added('asset-2')] }) });

    await add(['asset-1', 'asset-2']);
    await settle();

    expect(api.addAssetsToAlbum).toHaveBeenCalled();
    expect(primary).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ description: 'Added 2 assets to the album' }),
      { timeout: 5000 },
    );
    expect(info).not.toHaveBeenCalled();
  });
});

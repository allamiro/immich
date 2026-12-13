import { Route } from '#lib/route.ts';
import { albumMoveAnnouncerId } from '#lib/utils/album-move-announcer.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import { BulkIdErrorReason, type AlbumResponseDto, type AssetResponseDto } from '@immich/sdk';
import type { Page } from '@playwright/test';

const setup = (data: MockData, sourceOverrides: Partial<AlbumResponseDto> = {}) => {
  const assets = [
    factory.asset({ fileCreatedAt: '2026-06-20T12:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2026-06-10T12:00:00.000Z' }),
  ];
  data.addAssets(assets);
  const source = factory.album({ albumName: 'Holiday', ...sourceOverrides });
  const target = factory.album({ albumName: 'Trip' });
  data.addAlbums([source, target]).addToAlbum(source.id, assets);
  return { assets, source, target };
};

const albumAssets = (assets: AssetResponseDto[]) => ({
  json: {
    albums: { total: 0, count: 0, items: [], facets: [] },
    assets: {
      total: assets.length,
      count: assets.length,
      items: assets,
      facets: [],
      nextPage: null,
      nextCursor: null,
    },
  },
});

const dialogButton = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true });

const announcer = (page: Page) => page.locator(`#${albumMoveAnnouncerId}`);
const toast = (page: Page, key: string) =>
  page.getByText(key, { exact: true }).and(page.locator(`:not(#${albumMoveAnnouncerId})`));

const openAlbumOptions = (page: Page) => page.getByRole('button', { name: 'album_options', exact: true }).click();
const mergeMenuItem = (page: Page) => page.getByRole('menuitem', { name: 'merge_into_another_album', exact: true });

test('merges the album into another one, deletes it and opens the target', async ({ page, data, api, app }) => {
  const { assets, source, target } = setup(data);
  api.on({
    searchAssets: () => albumAssets(assets),
    moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => ({ id, success: true })) }),
    deleteAlbumIfEmpty: ({ params }) => {
      data.deleteAlbum(params.id);
      return { status: 204 };
    },
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await openAlbumOptions(page);
  await mergeMenuItem(page).click();
  await expect(app.dialog.getByText('merge_into_another_album', { exact: true })).toBeVisible();
  await expect(app.dialog.getByText('Holiday', { exact: true })).toHaveCount(0);
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(app.dialog.getByText('album_merge_confirm_title', { exact: true })).toBeVisible();
  await expect(dialogButton(page, 'cancel')).toBeFocused();
  await dialogButton(page, 'merge').click();

  await expect(page).toHaveURL(new RegExp(`/albums/${target.id}$`));
  await expect(toast(page, 'assets_merged_into_album_count')).toBeVisible();
  await expect(announcer(page)).toHaveText('assets_merged_into_album_count');
  expect(api.searchAssets).toHaveBeenCalledWith({ body: { filter: { albumIds: { any: [source.id] } }, size: 1000 } });
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: assets.map(({ id }) => id) },
  });
  expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: source.id } });
  expect(api.deleteAlbum).not.toHaveBeenCalled();
});

test('keeps the album and stays on it when the server finds it is not empty', async ({
  page,
  data,
  api,
  app,
  logger,
}) => {
  const { assets, source, target } = setup(data);
  api.on({
    searchAssets: () => albumAssets(assets),
    moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => ({ id, success: true })) }),
    deleteAlbumIfEmpty: () => ({ status: 409, json: { message: 'Album is not empty', statusCode: 409 } }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await openAlbumOptions(page);
  await mergeMenuItem(page).click();
  await app.dialog.getByText('Trip', { exact: true }).first().click();
  await dialogButton(page, 'merge').click();

  await expect(toast(page, 'album_merge_source_not_empty')).toBeVisible();
  await expect(toast(page, 'album_merge_partial_description')).toBeVisible();
  await expect(announcer(page)).toHaveText('album_merge_source_not_empty album_merge_partial_description');
  await expect(page).toHaveURL(new RegExp(`/albums/${source.id}$`));
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: assets.map(({ id }) => id) },
  });
  expect(api.deleteAlbumIfEmpty).toHaveBeenCalledWith({ params: { id: source.id } });
  expect(logger.error).toHaveBeenCalledWith(/409/);
});

test('keeps the album and stays on it when an asset could not be moved', async ({ page, data, api, app }) => {
  const { assets, source, target } = setup(data);
  api.on({
    searchAssets: () => albumAssets(assets),
    moveAssetsToAlbum: ({ body }) => ({
      json: body.assetIds.map((id, index) =>
        index === 0 ? { id, success: true } : { id, success: false, error: BulkIdErrorReason.NoPermission },
      ),
    }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await openAlbumOptions(page);
  await mergeMenuItem(page).click();
  await app.dialog.getByText('Trip', { exact: true }).first().click();
  await dialogButton(page, 'merge').click();

  await expect(toast(page, 'assets_cannot_be_moved_to_album_count')).toBeVisible();
  await expect(toast(page, 'album_merge_partial_description')).toBeVisible();
  await expect(announcer(page)).toHaveText('assets_cannot_be_moved_to_album_count album_merge_partial_description');
  await expect(page).toHaveURL(new RegExp(`/albums/${source.id}$`));
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: assets.map(({ id }) => id) },
  });
  expect(api.deleteAlbumIfEmpty).not.toHaveBeenCalled();
});

test('moves and deletes nothing when the confirmation is cancelled', async ({ page, data, api, app }) => {
  const { assets, source } = setup(data);
  api.on({ searchAssets: () => albumAssets(assets) });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await openAlbumOptions(page);
  await mergeMenuItem(page).click();
  await app.dialog.getByText('Trip', { exact: true }).first().click();
  await dialogButton(page, 'cancel').click();

  await expect(app.dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/albums/${source.id}$`));
  expect(api.searchAssets).toHaveBeenCalled();
  expect(api.moveAssetsToAlbum).not.toHaveBeenCalled();
  expect(api.deleteAlbumIfEmpty).not.toHaveBeenCalled();
});

test('is not offered for an album that is shared', async ({ page, data }) => {
  const { source } = setup(data, { shared: true, hasSharedLink: true });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await openAlbumOptions(page);
  await expect(page.getByRole('menuitem', { name: 'delete_album', exact: true })).toBeVisible();
  await expect(mergeMenuItem(page)).toHaveCount(0);
});

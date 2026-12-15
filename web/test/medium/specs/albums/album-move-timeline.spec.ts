import { Route } from '#lib/route.ts';
import { albumMoveAnnouncerId } from '#lib/utils/album-move-announcer.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/common/factories.ts';
import type { App } from '#test/medium/app.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import { AssetVisibility, BulkIdErrorReason, type AssetResponseDto } from '@immich/sdk';
import type { Page } from '@playwright/test';

const setup = (data: MockData) => {
  const assets = data.addTimeline({ years: 1 });
  const album = factory.album({ albumName: 'Trip' });
  data.addAlbums(album);
  return { assets, album };
};

const modalLogoBlockedByConnectSrc = /Connecting to 'data:image\/svg\+xml.*"connect-src/;

const moveButton = (page: Page) => page.getByLabel('move_to_album', { exact: true });
const announcer = (page: Page) => page.locator(`#${albumMoveAnnouncerId}`);
const toast = (page: Page, key: string) =>
  page.getByText(key, { exact: true }).and(page.locator(`:not(#${albumMoveAnnouncerId})`));

const archiveOnServer = (data: MockData, albumId: string, assetIds: string[]) => {
  data.addToAlbum(
    albumId,
    assetIds.map((id) => ({ id })),
  );
  data.updateAssets({ ids: assetIds, visibility: AssetVisibility.Archive });
};

const openInViewer = async (app: App, asset: AssetResponseDto) => {
  await app.timeline.thumbnail(asset).click();
  await app.viewer.waitForAsset(asset);
};

const openViewerMove = async (app: App) => {
  await app.viewer.moreButton.click();
  await app.viewer.menuItem('move_to_album').click();
  await expect(app.dialog.getByText('move_to_album', { exact: true })).toBeVisible();
};

const menuItemNames = async (page: Page) => {
  const names = await page.getByRole('menuitem').allInnerTexts();
  return names.map((name) => name.trim());
};

const moveToTrip = async (page: Page, app: App, assets: AssetResponseDto[]) => {
  for (const asset of assets) {
    await app.timeline.select(asset);
  }
  await moveButton(page).click();
  await expect(app.dialog.getByText('move_to_album', { exact: true })).toBeVisible();
  await app.dialog.getByText('Trip', { exact: true }).first().click();
};

test('offers Move to album in the Photos selection bar only', async ({ page, data, app }) => {
  const { assets, album } = setup(data);
  data.addToAlbum(album.id, assets.slice(0, 2));
  data.updateAssets({ ids: [assets[2].id], visibility: AssetVisibility.Archive });

  await page.goto(Route.photos());
  await app.timeline.select(assets[0]);
  await expect(app.timeline.selectionBar.addToAlbumButton).toBeVisible();
  await expect(moveButton(page)).toBeVisible();

  await page.goto(Route.viewAlbum({ id: album.id }));
  await app.timeline.select(assets[0]);
  await expect(app.timeline.selected).toHaveCount(1);
  await expect(moveButton(page)).toHaveCount(0);

  await page.goto(Route.archive());
  await app.timeline.select(assets[2]);
  await expect(app.timeline.selectionBar.unarchiveButton).toBeVisible();
  await expect(moveButton(page)).toHaveCount(0);
});

test('moves the selection from the Photos menu as well', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  api.on({
    moveTimelineAssetsToAlbum: ({ params, body }) => {
      archiveOnServer(data, params.id, body.assetIds);
      return { json: body.assetIds.map((id) => ({ id, success: true })) };
    },
  });
  await page.goto(Route.photos());
  await app.timeline.select(assets[0]);

  await page.getByLabel('menu', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'move_to_album', exact: true }).click();
  await expect(app.dialog.getByText('move_to_album', { exact: true })).toBeVisible();
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(toast(page, 'assets_moved_to_album_archived_title')).toBeVisible();
  await expect(app.timeline.thumbnail(assets[0])).toHaveCount(0);
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: [assets[0].id] },
  });
});

test('moves the selection into the album and out of Photos', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  const selected = assets.slice(0, 2);
  api.on({
    moveTimelineAssetsToAlbum: ({ params, body }) => {
      archiveOnServer(data, params.id, body.assetIds);
      return { json: body.assetIds.map((id) => ({ id, success: true })) };
    },
  });
  await page.goto(Route.photos());

  await moveToTrip(page, app, selected);

  await expect(toast(page, 'assets_moved_to_album_archived_title')).toBeVisible();
  await expect(toast(page, 'assets_moved_to_album_archived_count')).toBeVisible();
  await expect(announcer(page)).toHaveText('assets_moved_to_album_archived_count');
  await expect(announcer(page)).toHaveAttribute('aria-live', 'polite');
  await expect(app.timeline.thumbnail(selected[0])).toHaveCount(0);
  await expect(app.timeline.thumbnail(selected[1])).toHaveCount(0);
  await expect(app.timeline.thumbnail(assets[2])).toBeVisible();
  await expect(app.timeline.selected).toHaveCount(0);
  await expect(toast(page, 'assets_cannot_be_moved_to_album_count')).toHaveCount(0);
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: selected.map(({ id }) => id) },
  });

  await page.getByRole('button', { name: 'view_album', exact: true }).click();
  await expect(page).toHaveURL(Route.viewAlbum({ id: album.id }));
  await expect(app.timeline.thumbnail(selected[0])).toBeVisible();
  await expect(app.timeline.thumbnail(selected[1])).toBeVisible();
});

test('keeps the assets that could not be moved and says so', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  const [moved, refused] = assets;
  api.on({
    moveTimelineAssetsToAlbum: ({ params }) => {
      archiveOnServer(data, params.id, [moved.id]);
      return {
        json: [
          { id: moved.id, success: true },
          { id: refused.id, success: false, error: BulkIdErrorReason.NoPermission },
        ],
      };
    },
  });
  await page.goto(Route.photos());

  await moveToTrip(page, app, [moved, refused]);

  await expect(toast(page, 'assets_moved_to_album_archived_count').first()).toBeVisible();
  await expect(toast(page, 'assets_cannot_be_moved_to_album_count').first()).toBeVisible();
  await expect(announcer(page)).toHaveText(
    'assets_moved_to_album_archived_count assets_cannot_be_moved_to_album_count',
  );
  await expect(app.timeline.thumbnail(moved)).toHaveCount(0);
  await expect(app.timeline.thumbnail(refused)).toBeVisible();
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: [moved.id, refused.id] },
  });
});

test('keeps the selection and every asset when nothing could be moved', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  const selected = assets.slice(0, 2);
  api.on({
    moveTimelineAssetsToAlbum: ({ body }) => ({
      json: body.assetIds.map((id) => ({ id, success: false, error: BulkIdErrorReason.NoPermission })),
    }),
  });
  await page.goto(Route.photos());

  await moveToTrip(page, app, selected);

  await expect(toast(page, 'assets_cannot_be_moved_to_album_count')).toBeVisible();
  await expect(announcer(page)).toHaveText('assets_cannot_be_moved_to_album_count');
  await expect(toast(page, 'assets_moved_to_album_archived_count')).toHaveCount(0);
  await expect(app.timeline.thumbnail(selected[0])).toBeVisible();
  await expect(app.timeline.thumbnail(selected[1])).toBeVisible();
  await expect(app.timeline.selected).toHaveCount(2);
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: selected.map(({ id }) => id) },
  });
});

test('gives the album list the height of a phone screen when moving', async ({ page, data, app, logger }) => {
  expect(logger.error).toHaveBeenCalledWith(modalLogoBlockedByConnectSrc);
  const { assets } = setup(data);
  data.addAlbums(Array.from({ length: 20 }, (_, index) => factory.album({ albumName: `Album ${index}` })));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(Route.photos());
  const list = app.dialog.locator('.immich-scrollbar.overflow-y-auto');
  const listHeight = async () => {
    const box = await list.boundingBox();
    return box?.height ?? 0;
  };

  await app.timeline.select(assets[0]);
  await moveButton(page).click();
  await expect(app.dialog.getByText('Album 19', { exact: true }).first()).toBeAttached();
  await expect.poll(listHeight).toBeGreaterThan(600);
  await page.keyboard.press('Escape');

  await app.timeline.selectionBar.addToAlbumButton.click();
  await expect(app.dialog.getByText('Album 19', { exact: true }).first()).toBeAttached();
  await expect.poll(listHeight).toBeLessThanOrEqual(400);
});

test('adds the selection to an album by name from the Photos menu', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  await page.goto(Route.photos());
  await app.timeline.select(assets[0]);

  await page.getByLabel('menu', { exact: true }).click();
  const names = await menuItemNames(page);
  expect(names.slice(0, 3)).toEqual(['download', 'add_to_album', 'move_to_album']);
  await page.getByRole('menuitem', { name: 'add_to_album', exact: true }).click();
  await expect(app.timeline.albumPicker.title).toBeVisible();
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(app.toast('assets_added_to_album_count')).toBeVisible();
  await expect(app.timeline.thumbnail(assets[0])).toBeVisible();
  expect(api.addAssetsToAlbum).toHaveBeenCalledWith({ params: { id: album.id }, body: { ids: [assets[0].id] } });
});

test('offers Move to album in the viewer menu on Photos, not in archive or favorites', async ({ page, data, app }) => {
  const { assets } = setup(data);
  const [onPhotos, favorite, archived] = assets;
  data.updateAssets({ ids: [favorite.id], isFavorite: true });
  data.updateAssets({ ids: [archived.id], visibility: AssetVisibility.Archive });

  await page.goto(Route.photos());
  await openInViewer(app, onPhotos);
  await app.viewer.moreButton.click();
  const names = await menuItemNames(page);
  expect(names[names.indexOf('add_to_album') + 1]).toBe('move_to_album');

  await page.goto(Route.favorites());
  await openInViewer(app, favorite);
  await app.viewer.moreButton.click();
  await expect(app.viewer.menuItem('add_to_album')).toBeVisible();
  await expect(app.viewer.menuItem('move_to_album')).toHaveCount(0);

  await page.goto(Route.archive());
  await openInViewer(app, archived);
  await app.viewer.moreButton.click();
  await expect(app.viewer.menuItem('add_to_album')).toBeVisible();
  await expect(app.viewer.menuItem('move_to_album')).toHaveCount(0);
});

test('moves the open photo from the viewer and goes on to the next one', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  const [asset, next] = assets;
  api.on({
    moveTimelineAssetsToAlbum: ({ params, body }) => {
      archiveOnServer(data, params.id, body.assetIds);
      return { json: body.assetIds.map((id) => ({ id, success: true })) };
    },
  });
  await page.goto(Route.photos());
  await openInViewer(app, asset);

  await openViewerMove(app);
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(toast(page, 'assets_moved_to_album_archived_title')).toBeVisible();
  await expect(announcer(page)).toHaveText('assets_moved_to_album_archived_count');
  await app.viewer.waitForAsset(next);
  await expect(page).toHaveURL(Route.viewAsset({ id: next.id }));
  await expect(app.viewer.media(asset)).toHaveCount(0);
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: [asset.id] },
  });

  await app.viewer.backButton.click();
  await expect(app.timeline.thumbnail(next)).toBeVisible();
  await expect(app.timeline.thumbnail(asset)).toHaveCount(0);
});

test('closes the viewer after moving the only photo', async ({ page, data, api, app }) => {
  const asset = factory.asset();
  const album = factory.album({ albumName: 'Trip' });
  data.addAssets(asset).addAlbums(album);
  api.on({
    moveTimelineAssetsToAlbum: ({ params, body }) => {
      archiveOnServer(data, params.id, body.assetIds);
      return { json: body.assetIds.map((id) => ({ id, success: true })) };
    },
  });
  await page.goto(Route.photos());
  await openInViewer(app, asset);

  await openViewerMove(app);
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(toast(page, 'assets_moved_to_album_archived_title')).toBeVisible();
  await expect(app.viewer.root).toHaveCount(0);
  await expect(app.timeline.thumbnail(asset)).toHaveCount(0);
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: [asset.id] },
  });
});

test('stays on another photo when a move finishes after its viewer was closed', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  const [moved, other] = assets;
  const answer = Promise.withResolvers<void>();
  api.on({
    moveTimelineAssetsToAlbum: async ({ params, body }) => {
      await answer.promise;
      archiveOnServer(data, params.id, body.assetIds);
      return { json: body.assetIds.map((id) => ({ id, success: true })) };
    },
  });
  await page.goto(Route.photos());
  await openInViewer(app, moved);
  await openViewerMove(app);
  await app.dialog.getByText('Trip', { exact: true }).first().click();
  await expect(app.dialog).toBeHidden();

  await app.viewer.backButton.click();
  await openInViewer(app, other);
  answer.resolve();

  await expect(toast(page, 'assets_moved_to_album_archived_title')).toBeVisible();
  await expect(app.timeline.thumbnail(moved)).toHaveCount(0);
  const leavesOtherPhoto = page.waitForURL((url) => !url.pathname.endsWith(other.id), { timeout: 1000 });
  await expect(leavesOtherPhoto).rejects.toThrow();
  await app.viewer.waitForAsset(other);
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: [moved.id] },
  });

  await app.viewer.backButton.click();
  await expect(app.timeline.thumbnail(other)).toBeVisible();
});

test('keeps the photo open when the viewer move is cancelled or refused', async ({ page, data, api, app }) => {
  const { assets, album } = setup(data);
  const [asset] = assets;
  api.on({
    moveTimelineAssetsToAlbum: ({ body }) => ({
      json: body.assetIds.map((id) => ({ id, success: false, error: BulkIdErrorReason.NoPermission })),
    }),
  });
  await page.goto(Route.photos());
  await openInViewer(app, asset);

  await openViewerMove(app);
  await page.keyboard.press('Escape');
  await expect(app.dialog).toBeHidden();
  await app.viewer.waitForAsset(asset);
  await expect(page).toHaveURL(Route.viewAsset({ id: asset.id }));
  expect(api.moveTimelineAssetsToAlbum).not.toHaveBeenCalled();

  await openViewerMove(app);
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(toast(page, 'assets_cannot_be_moved_to_album_count')).toBeVisible();
  await expect(toast(page, 'assets_moved_to_album_archived_title')).toHaveCount(0);
  await app.viewer.waitForAsset(asset);
  await expect(page).toHaveURL(Route.viewAsset({ id: asset.id }));
  expect(api.moveTimelineAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: album.id },
    body: { assetIds: [asset.id] },
  });

  await app.viewer.backButton.click();
  await expect(app.timeline.thumbnail(asset)).toBeVisible();
});

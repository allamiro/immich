import { Route } from '#lib/route.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import { BulkIdErrorReason, type AssetResponseDto } from '@immich/sdk';
import type { Page } from '@playwright/test';

const setup = (data: MockData, alreadyInTarget: number) => {
  const assets = [
    factory.asset({ fileCreatedAt: '2026-06-20T12:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2026-06-10T12:00:00.000Z' }),
  ];
  const notSelected = factory.asset({ fileCreatedAt: '2026-06-01T12:00:00.000Z' });
  data.addAssets([...assets, notSelected]);
  const source = factory.album({ albumName: 'Holiday' });
  const target = factory.album({ albumName: 'Trip' });
  data
    .addAlbums([source, target])
    .addToAlbum(source.id, [...assets, notSelected])
    .addToAlbum(target.id, assets.slice(0, alreadyInTarget));
  return { assets, notSelected, source, target, duplicates: assets.slice(0, alreadyInTarget) };
};

const inBoth = (duplicates: AssetResponseDto[]) => ({
  json: { assets: { count: duplicates.length, items: duplicates, nextPage: null, nextCursor: null } },
});

const selectAndOpenMove = async (page: Page, assets: AssetResponseDto[]) => {
  for (const asset of assets) {
    const thumbnail = page.locator(`[data-thumbnail-focus-container][data-asset="${asset.id}"]`);
    await thumbnail.hover();
    await thumbnail.getByRole('checkbox').click();
  }
  await page.getByLabel('menu', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'move_to_album', exact: true }).click();
};

const moveToTrip = async (page: Page, assets: AssetResponseDto[]) => {
  await selectAndOpenMove(page, assets);
  await page.getByRole('dialog').getByText('Trip', { exact: true }).first().click();
};

test('asks about the assets already in the target and moves only the others', async ({ page, data, api, app }) => {
  const { assets, source, target, duplicates } = setup(data, 1);
  api.on({
    searchAssets: () => inBoth(duplicates),
    moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => ({ id, success: true })) }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await moveToTrip(page, assets);

  await expect(app.dialog.getByText('move_to_album_duplicates_some_title', { exact: true })).toBeVisible();
  await expect(app.dialogButton('cancel')).toBeVisible();
  await expect(app.dialogButton('move_to_album_duplicates_move_all')).toBeVisible();
  expect(api.searchAssets).toHaveBeenCalledWith({
    body: {
      filter: {
        albumIds: { all: [source.id, target.id] },
        or: assets.map(({ id }) => ({ id: { eq: id } })),
      },
      size: 1000,
    },
  });

  await app.dialogButton('move_to_album_duplicates_skip').click();

  await expect(app.toast('assets_moved_to_album_skipped_count')).toBeVisible();
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: [assets[1].id] },
  });
});

test('keeps both or removes from this album when every asset is already there', async ({ page, data, api, app }) => {
  const { assets, source, target, duplicates } = setup(data, 2);
  api.on({
    searchAssets: () => inBoth(duplicates),
    moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => ({ id, success: true })) }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await moveToTrip(page, assets);
  await expect(app.dialog.getByText('move_to_album_duplicates_all_title', { exact: true })).toBeVisible();
  await expect(app.dialogButton('move_to_album_duplicates_move_all')).toHaveCount(0);
  await app.dialogButton('move_to_album_duplicates_keep_both').click();
  await expect(app.dialog).toBeHidden();
  expect(api.moveAssetsToAlbum).not.toHaveBeenCalled();

  await page.getByLabel('menu', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'move_to_album', exact: true }).click();
  await page.getByRole('dialog').getByText('Trip', { exact: true }).first().click();
  await app.dialogButton('move_to_album_duplicates_remove').click();

  await expect(app.toast('assets_removed_already_in_album_count')).toBeVisible();
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: assets.map(({ id }) => id) },
  });
});

test('moves without asking when no asset is in the target yet', async ({ page, data, api, app }) => {
  const { assets, source, target } = setup(data, 0);
  api.on({
    searchAssets: () => inBoth([]),
    moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => ({ id, success: true })) }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await moveToTrip(page, assets);

  await expect(app.toast('assets_moved_to_album_count')).toBeVisible();
  await expect(app.dialog.getByText('move_to_album_duplicates_some_title', { exact: true })).toHaveCount(0);
  expect(api.searchAssets).toHaveBeenCalled();
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: assets.map(({ id }) => id) },
  });
});

test('says the album already had the asset instead of reporting success', async ({ page, data, api, app }) => {
  const { assets, source, target } = setup(data, 2);
  api.on({
    addAssetsToAlbum: ({ body }) => ({
      json: body.ids.map((id) => ({ id, success: false, error: BulkIdErrorReason.Duplicate })),
    }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  const thumbnail = page.locator(`[data-thumbnail-focus-container][data-asset="${assets[0].id}"]`);
  await thumbnail.hover();
  await thumbnail.getByRole('checkbox').click();
  await page.getByLabel('add_to_album', { exact: true }).click();
  await page.getByRole('dialog').getByText('Trip', { exact: true }).first().click();

  await expect(app.toast('add_to_album_bottom_sheet_already_exists')).toBeVisible();
  await expect(app.toast('assets_already_in_album_nothing_changed_count')).toBeVisible();
  await expect(app.toast('assets_were_part_of_album_count')).toHaveCount(0);
  expect(api.addAssetsToAlbum).toHaveBeenCalledWith({ params: { id: target.id }, body: { ids: [assets[0].id] } });
});

test('asks again before moving every asset of the album', async ({ page, data, api, app }) => {
  const { assets, notSelected, source, target } = setup(data, 0);
  const everyAsset = [...assets, notSelected];
  api.on({
    searchAssets: () => inBoth([]),
    moveAssetsToAlbum: ({ body }) => ({ json: body.assetIds.map((id) => ({ id, success: true })) }),
  });
  await page.goto(Route.viewAlbum({ id: source.id }));

  await selectAndOpenMove(page, everyAsset);

  await expect(app.dialog.getByText('move_to_album_whole_album_title', { exact: true })).toBeVisible();
  await expect(app.dialog.getByText('move_to_album_whole_album_description', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Trip', { exact: true })).toHaveCount(0);
  await app.dialogButton('cancel').click();
  await expect(app.dialog).toBeHidden();
  expect(api.searchAssets).not.toHaveBeenCalled();
  expect(api.moveAssetsToAlbum).not.toHaveBeenCalled();

  await page.getByLabel('menu', { exact: true }).click();
  await page.getByRole('menuitem', { name: 'move_to_album', exact: true }).click();
  await app.dialogButton('move_to_album_whole_album_confirm').click();
  await page.getByRole('dialog').getByText('Trip', { exact: true }).first().click();

  await expect(app.toast('assets_moved_to_album_count')).toBeVisible();
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: everyAsset.map(({ id }) => id) },
  });
});

test('shift-click between two assets taken at the same time selects only those two', async ({ page, data, app }) => {
  const sameTime = '2026-06-20T12:00:00.000Z';
  const [first, second] = [factory.asset({ fileCreatedAt: sameTime }), factory.asset({ fileCreatedAt: sameTime })];
  const older = [
    factory.asset({ fileCreatedAt: '2026-06-10T12:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2026-05-01T12:00:00.000Z' }),
  ];
  data.addAssets([first, second, ...older]);
  const source = factory.album({ albumName: 'Holiday' });
  data.addAlbums(source).addToAlbum(source.id, [first, second, ...older]);
  await page.goto(Route.viewAlbum({ id: source.id }));

  await app.timeline.select(second);
  await page.keyboard.down('Shift');
  await app.timeline.thumbnail(first).hover();
  await expect(app.timeline.selectionCandidates).toHaveCount(2);
  await app.timeline.select(first);
  await page.keyboard.up('Shift');
  await page.mouse.move(0, 0);

  await expect(app.timeline.selected).toHaveCount(2);
  for (const asset of older) {
    await expect(app.timeline.thumbnail(asset)).not.toHaveAttribute('data-selected');
  }
});

test('moves the open photo to another album from the viewer and goes on to the next one', async ({
  page,
  data,
  api,
  app,
}) => {
  const { assets, source, target } = setup(data, 0);
  const [asset, next] = assets;
  api.on({
    searchAssets: () => inBoth([]),
    moveAssetsToAlbum: ({ params, body }) => {
      data.removeFromAlbum(params.id, body.assetIds);
      return { json: body.assetIds.map((id) => ({ id, success: true })) };
    },
  });
  await page.goto(Route.viewAlbum({ id: source.id }));
  await app.timeline.thumbnail(asset).click();
  await app.viewer.waitForAsset(asset);

  await app.viewer.moreButton.click();
  const menuItems = await page.getByRole('menuitem').allInnerTexts();
  const names = menuItems.map((name) => name.trim());
  const addToAlbum = names.indexOf('add_to_album');
  expect(names.slice(addToAlbum, addToAlbum + 3)).toEqual(['add_to_album', 'move_to_album', 'remove_from_album']);
  await app.viewer.menuItem('move_to_album').click();
  await expect(app.dialog.getByText('move_to_album', { exact: true })).toBeVisible();
  await expect(app.dialog.getByText('Holiday', { exact: true })).toHaveCount(0);
  await app.dialog.getByText('Trip', { exact: true }).first().click();

  await expect(app.toast('assets_moved_to_album_count')).toBeVisible();
  await app.viewer.waitForAsset(next);
  await expect(page).toHaveURL(new RegExp(`/photos/${next.id}`));
  await expect(app.viewer.media(asset)).toHaveCount(0);
  expect(api.searchAssets).toHaveBeenCalledWith({
    body: { filter: { albumIds: { all: [source.id, target.id] }, or: [{ id: { eq: asset.id } }] }, size: 1000 },
  });
  expect(api.moveAssetsToAlbum).toHaveBeenCalledWith({
    params: { id: source.id },
    body: { targetAlbumId: target.id, assetIds: [asset.id] },
  });

  await app.viewer.backButton.click();
  await expect(app.timeline.thumbnail(next)).toBeVisible();
  await expect(app.timeline.thumbnail(asset)).toHaveCount(0);
});

test('keeps the photo open in the album when the viewer move is cancelled', async ({ page, data, api, app }) => {
  const { assets, source } = setup(data, 0);
  const [asset] = assets;
  await page.goto(Route.viewAlbum({ id: source.id }));
  await app.timeline.thumbnail(asset).click();
  await app.viewer.waitForAsset(asset);

  await app.viewer.moreButton.click();
  await app.viewer.menuItem('move_to_album').click();
  await expect(app.dialog.getByText('move_to_album', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(app.dialog).toBeHidden();
  await app.viewer.waitForAsset(asset);
  await expect(page).toHaveURL(new RegExp(`/photos/${asset.id}`));
  expect(api.searchAssets).not.toHaveBeenCalled();
  expect(api.moveAssetsToAlbum).not.toHaveBeenCalled();

  await app.viewer.backButton.click();
  await expect(app.timeline.thumbnail(asset)).toBeVisible();
});

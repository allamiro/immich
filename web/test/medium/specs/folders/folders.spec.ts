import { Route } from '#lib/route.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';

test.describe('folders', () => {
  test('trashing an asset from the viewer removes it from the folder', async ({ page, data, api, app }) => {
    const asset = factory.asset({ originalPath: '/library/trip/a.jpg', originalFileName: 'a.jpg' });
    const next = factory.asset({ originalPath: '/library/trip/b.jpg', originalFileName: 'b.jpg' });
    data.addAssets([asset, next]);
    api.on({
      getUniqueOriginalPaths: () => ({ json: ['/library/trip'] }),
      getAssetsByOriginalPath: () => ({
        json: data
          .timelineAssets()
          .sort((first, second) => first.originalFileName.localeCompare(second.originalFileName)),
      }),
    });
    await page.goto(Route.folders({ path: '/library/trip' }));
    await app.timeline.thumbnail(asset).click();
    await app.viewer.waitForAsset(asset);

    await app.viewer.deleteButton.click();
    await app.viewer.waitForAsset(next);
    await app.viewer.backButton.click();

    await expect(app.timeline.thumbnail(next)).toBeVisible();
    await expect(app.timeline.thumbnail(asset)).toHaveCount(0);
    expect(api.deleteAssets).toHaveBeenCalledWith({ body: { ids: [asset.id], force: false } });
  });

  test('an asset trashed elsewhere disappears from the open folder', async ({ page, data, api, app }) => {
    const asset = factory.asset({ originalPath: '/library/trip/a.jpg', originalFileName: 'a.jpg' });
    const next = factory.asset({ originalPath: '/library/trip/b.jpg', originalFileName: 'b.jpg' });
    data.addAssets([asset, next]);
    let folderAssets = [asset, next];
    api.on({
      getUniqueOriginalPaths: () => ({ json: ['/library/trip'] }),
      getAssetsByOriginalPath: () => ({ json: folderAssets }),
    });
    await page.goto(Route.folders({ path: '/library/trip' }));
    await expect(app.timeline.thumbnail(asset)).toBeVisible();

    folderAssets = [next];
    await expect(() => api.emit('on_asset_trash', [asset.id])).toPass();

    await expect(app.timeline.thumbnail(asset)).toHaveCount(0);
    await expect(app.timeline.thumbnail(next)).toBeVisible();
  });
});

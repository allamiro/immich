import { Route } from '#lib/route.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';

test('a failed location save shows an error and keeps the selection', async ({ page, data, api, logger, app }) => {
  const located = factory.asset({ exifInfo: { latitude: 48.85, longitude: 2.35 } });
  const missing = factory.asset();
  data.addAssets([located, missing]);
  api.on({ updateAssets: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }) });
  await page.goto(Route.geolocationUtility());
  await app.geolocation.thumbnail(located).click();
  await app.geolocation.thumbnail(missing).click();
  await app.geolocation.applyButton.click();

  await app.dialog.getByRole('button', { name: 'confirm', exact: true }).click();

  await expect(app.toast('Server error')).toBeVisible();
  await expect(app.geolocation.unselectAllButton).toBeEnabled();
  expect(logger.error).toHaveBeenCalledWith(/500/);
  expect(api.updateAssets).toHaveBeenCalledWith({
    body: { ids: [missing.id], latitude: 48.85, longitude: 2.35 },
  });
});

test.describe('geolocation', () => {
  for (const width of [1024, 820, 390, 360, 320]) {
    test(`keeps every button on a ${width}px screen`, async ({ page, data, app }) => {
      const asset = factory.asset();
      data.addAssets(asset);
      await page.setViewportSize({ width, height: 844 });
      await page.goto(Route.geolocationUtility());
      await app.timeline.thumbnail(asset).click();

      for (const name of ['location_picker_choose_on_map', 'unselect_all', 'apply_count']) {
        await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
      }
      await expect(page.getByRole('button', { name: 'apply_count', exact: true })).toHaveText('apply_count');
    });
  }
});

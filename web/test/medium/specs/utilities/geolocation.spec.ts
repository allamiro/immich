import { Route } from '#lib/route.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';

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

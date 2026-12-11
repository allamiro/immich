import { Route } from '#lib/route.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/common/factories.ts';
import type { App } from '#test/medium/app.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import type { AssetResponseDto } from '@immich/sdk';

const setup = (data: MockData) => {
  const newest = [
    factory.asset({ fileCreatedAt: '2026-06-20T14:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2026-06-20T12:00:00.000Z' }),
  ];
  const middle = [
    factory.asset({ fileCreatedAt: '2026-06-15T14:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2026-06-15T12:00:00.000Z' }),
  ];
  const oldest = [
    factory.asset({ fileCreatedAt: '2026-06-10T14:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2026-06-10T12:00:00.000Z' }),
  ];
  const outside = factory.asset({ fileCreatedAt: '2026-06-01T12:00:00.000Z' });
  const everyAsset = [...newest, ...middle, ...oldest, outside];
  data.addAssets(everyAsset);
  const album = factory.album({ albumName: 'Holiday' });
  data.addAlbums(album).addToAlbum(album.id, everyAsset);
  return { album, newest, middle, oldest, outside };
};

const expectSelected = async (app: App, selected: AssetResponseDto[], notSelected: AssetResponseDto[]) => {
  await expect(app.timeline.selected).toHaveCount(selected.length);
  for (const asset of selected) {
    await expect(app.timeline.thumbnail(asset)).toHaveAttribute('data-selected');
  }
  for (const asset of notSelected) {
    await expect(app.timeline.thumbnail(asset)).not.toHaveAttribute('data-selected');
  }
};

test('shift-click after selecting a day selects every asset up to the clicked one', async ({ page, data, app }) => {
  const { album, newest, middle, oldest, outside } = setup(data);
  await page.goto(Route.viewAlbum({ id: album.id }));

  await app.timeline.selectDay(newest[0]);
  await page.keyboard.down('Shift');
  await app.timeline.thumbnail(oldest[0]).hover();
  await app.timeline.thumbnail(oldest[0]).getByRole('checkbox').click();
  await page.keyboard.up('Shift');
  await page.mouse.move(0, 0);

  await expectSelected(app, [...newest, ...middle, oldest[0]], [oldest[1], outside]);
});

test('shift-click on a later day selects every asset from the selected one through that day', async ({
  page,
  data,
  app,
}) => {
  const { album, newest, middle, oldest, outside } = setup(data);
  await page.goto(Route.viewAlbum({ id: album.id }));

  await app.timeline.select(newest[1]);
  await page.keyboard.down('Shift');
  await app.timeline.selectDay(oldest[0]);
  await page.keyboard.up('Shift');
  await page.mouse.move(0, 0);

  await expectSelected(app, [newest[1], ...middle, ...oldest], [newest[0], outside]);
});

test('shift-click on an earlier day selects every asset from that day through the selected one', async ({
  page,
  data,
  app,
}) => {
  const { album, newest, middle, oldest, outside } = setup(data);
  await page.goto(Route.viewAlbum({ id: album.id }));

  await app.timeline.select(oldest[0]);
  await page.keyboard.down('Shift');
  await app.timeline.selectDay(newest[0]);
  await page.keyboard.up('Shift');
  await page.mouse.move(0, 0);

  await expectSelected(app, [...newest, ...middle, oldest[0]], [oldest[1], outside]);
});

test('a Shift keyup the page never received does not turn the next pick into a range', async ({ page, data, app }) => {
  const { album, newest, middle, oldest, outside } = setup(data);
  await page.goto(Route.viewAlbum({ id: album.id }));

  await app.timeline.select(newest[0]);
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true })));
  await app.timeline.thumbnail(oldest[0]).hover();
  await expect(app.timeline.selectionCandidates).toHaveCount(0);
  await app.timeline.thumbnail(oldest[0]).getByRole('checkbox').click();
  await page.mouse.move(0, 0);

  await expectSelected(app, [newest[0], oldest[0]], [newest[1], ...middle, oldest[1], outside]);
});

test('clearing the selection while a shift-clicked day range loads keeps it cleared', async ({ page, data, app }) => {
  const newest = factory.asset({ fileCreatedAt: '2026-06-20T12:00:00.000Z' });
  const slowMonth = factory.asset({ fileCreatedAt: '2026-03-15T12:00:00.000Z' });
  const oldestDay = [
    factory.asset({ fileCreatedAt: '2025-12-10T14:00:00.000Z' }),
    factory.asset({ fileCreatedAt: '2025-12-10T12:00:00.000Z' }),
  ];
  data.addAssets([newest, slowMonth, ...oldestDay]);
  const album = factory.album({ albumName: 'Holiday' });
  data.addAlbums(album).addToAlbum(album.id, [newest, slowMonth, ...oldestDay]);
  const { promise: released, resolve: release } = Promise.withResolvers<void>();
  await page.route(/\/api\/timeline\/bucket\?.*timeBucket=2026-03-01/, async (route) => {
    await released;
    await route.fallback();
  });
  await page.goto(Route.viewAlbum({ id: album.id }));

  await app.timeline.select(newest);
  await page.keyboard.down('Shift');
  await app.timeline.selectDay(oldestDay[0]);
  await page.keyboard.up('Shift');
  await app.timeline.selectionBar.closeButton.click();
  await expect(app.timeline.selected).toHaveCount(0);
  release();

  await expect(app.timeline.thumbnail(slowMonth)).toBeVisible();
  await expect(app.timeline.selected).toHaveCount(0);
});

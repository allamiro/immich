import { Route } from '#lib/route.ts';
import { factory } from '#test/common/factories.ts';
import { expect, test } from '#test/medium/fixtures.ts';
import type { Page, Request } from '@playwright/test';

const mapMarkers = (page: Page) => page.locator('.maplibregl-marker');

const builtinStyle = { light: '/fork/map/light.json', dark: '/fork/map/dark.json' };
const builtinFiles = [
  '/fork/map/light.json',
  '/fork/map/countries.json',
  '/fork/map/lakes.json',
  '/fork/map/places.json',
];

const isNetworkRequest = (request: Request) => /^(https?|wss?):/.test(request.url());

const recordNetworkRequests = (page: Page) => {
  const urls: URL[] = [];
  const record = (request: Request) => {
    if (isNetworkRequest(request)) {
      urls.push(new URL(request.url()));
    }
  };
  page.on('request', record);
  return { urls, stop: () => page.off('request', record) };
};

const waitForBuiltinFiles = (page: Page) =>
  Promise.all(
    builtinFiles.map((file) =>
      page.waitForResponse((response) => new URL(response.url()).pathname === file && response.ok()),
    ),
  );

test('draws the built-in map without leaving the server', async ({ page, data, api, baseURL }) => {
  data.publicConfig.map.lightStyle = builtinStyle.light;
  data.publicConfig.map.darkStyle = builtinStyle.dark;
  data.addAssets([
    factory.asset({ exifInfo: { latitude: 38.72, longitude: -9.14 } }),
    factory.asset({ exifInfo: { latitude: 52.23, longitude: 21.01 } }),
  ]);
  api.on({ getMapMarkers: () => ({ json: data.mapMarkers() }) });
  const requests = recordNetworkRequests(page);
  const builtinFilesLoaded = waitForBuiltinFiles(page);

  await page.goto(Route.map());
  await builtinFilesLoaded;
  await expect(mapMarkers(page).first()).toBeVisible();
  await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('Made with Natural Earth');
  await page.waitForLoadState('networkidle');
  requests.stop();

  const { host } = new URL(baseURL!);
  expect(requests.urls.filter((url) => url.host !== host).map(({ href }) => href)).toEqual([]);
});

test('still opens the asset of a marker on the built-in map', async ({ page, data, api, app }) => {
  data.publicConfig.map.lightStyle = builtinStyle.light;
  data.publicConfig.map.darkStyle = builtinStyle.dark;
  const asset = factory.asset({ exifInfo: { latitude: 38.97, longitude: -109.71 } });
  data.addAssets(asset);
  api.on({ getMapMarkers: () => ({ json: data.mapMarkers() }) });
  const builtinFilesLoaded = waitForBuiltinFiles(page);

  await page.goto(Route.map());
  await builtinFilesLoaded;
  await mapMarkers(page).first().click({ force: true });

  await app.viewer.waitForAsset(asset);
  expect(api.getAssetInfo).toHaveBeenCalledWith({ params: { id: asset.id } });
});

test('tells the admin during onboarding that the built-in map makes no outside requests', async ({ page, data }) => {
  data.isOnboarded = false;
  await page.goto(Route.onboarding({ step: 'server_privacy' }));

  await expect(page.getByText('admin.map_fork_implications', { exact: true })).toBeVisible();
  await expect(page.getByText('admin.map_implications', { exact: true })).toHaveCount(0);
});

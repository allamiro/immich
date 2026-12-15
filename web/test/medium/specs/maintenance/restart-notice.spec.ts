import { Route } from '#lib/route.ts';
import { expect, test } from '#test/medium/fixtures.ts';

test('follows the server into maintenance mode without waiting for a new live connection', async ({
  page,
  data,
  api,
  app,
}) => {
  await page.goto(Route.albums());
  await expect(app.albums.createAlbumButton).toBeVisible();

  await expect(() => api.emit('AppRestartV1', { isMaintenanceMode: true })).toPass();
  await expect(page.getByText('server_restarting_title', { exact: true })).toBeVisible();
  data.serverConfig.maintenanceMode = true;

  await expect(page).toHaveURL(/\/maintenance\?/);
  await expect(app.maintenanceMode.title).toBeVisible();
  expect(api.maintenanceLogin).toHaveBeenCalledWith({ body: {} });
});

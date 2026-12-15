import { Route } from '#lib/route.ts';
import { test } from '#test/unit/fixtures.ts';
import type { PageComponent } from '#test/unit/mocks/mock.ts';
import { describe, expect } from 'vitest';
import { page } from 'vitest/browser';
import english from '../../../../../i18n/en.json';
import SystemSettingsPage from '../../../routes/admin/system-settings/+page.svelte';
import { load as loadSystemSettings } from '../../../routes/admin/system-settings/+page.ts';

const builtinMapNotice = 'admin.map_fork_implications';
const externalTileServiceNotice = 'admin.map_implications';

describe('map privacy wording', () => {
  test('says in English that the built-in map stays on the server and a custom style does not', () => {
    const notice = english.admin.map_fork_implications;

    expect(notice).toContain('makes no outside requests');
    expect(notice).toContain("custom style URL, if set, loads from that URL's host");
    expect(notice).not.toContain('immich.cloud');
  });

  test('is what the admin map settings show, next to the built-in default', async ({
    data,
    router,
    render,
    settle,
    app,
  }) => {
    data.adminConfig.map.lightStyle = '/fork/map/light.json';
    data.adminConfig.map.darkStyle = '/fork/map/dark.json';
    await router.goto(Route.systemSettings());
    await render(SystemSettingsPage as unknown as PageComponent, loadSystemSettings);
    await app.admin.settings.open('admin.map_gps_settings');
    await app.admin.settings.open('admin.map_settings');
    await settle();

    await expect.element(page.getByText(builtinMapNotice, { exact: true })).toBeVisible();
    await expect.element(page.getByText(externalTileServiceNotice, { exact: true })).not.toBeInTheDocument();
    await expect.element(page.getByText('admin.map_fork_style_description', { exact: true }).first()).toBeVisible();
    await expect
      .element(page.elementLocator(document.querySelector('input[name="admin.map_light_style"]')!))
      .toHaveValue('/fork/map/light.json');
  });
});

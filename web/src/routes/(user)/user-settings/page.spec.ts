import { OpenQueryParam } from '#lib/constants.ts';
import { Route } from '#lib/route.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { expect } from 'vitest';
import { page } from 'vitest/browser';
import Page from './+page.svelte';
import { load } from './+page.ts';

test('links to the OAuth account management page', async ({ data, router, render, app }) => {
  data.user.oauthId = 'oauth-user';
  data.userConfig.oauth.enabled = true;
  data.userConfig.oauth.accountManagementUrl = 'https://idp.example/account';
  await router.goto(Route.userSettings({ isOpen: OpenQueryParam.OAUTH }));

  await render(Page, load);

  await expect.element(app.settings.manageOauthAccountLink).toHaveAttribute('href', 'https://idp.example/account');
});

test('saves the stack settings', async ({ router, render, settle, api, app }) => {
  await router.goto(Route.userSettings());
  await render(Page, load);
  await app.settings.section('stacks_settings').click();

  await expect.element(app.settings.switch('stack_raw_jpeg_automatically')).not.toBeChecked();
  await app.settings.switch('stack_raw_jpeg_automatically').click();
  await app.settings.saveButton.click();
  await settle();

  expect(api.updateMyPreferences).toHaveBeenCalledWith({ body: { stacks: { autoStackRawJpeg: true } } });
  expect(api.stackRawJpegPairs).not.toHaveBeenCalled();
  await expect.element(app.toast('saved_settings')).toBeVisible();
});

test('shows the saved stack setting', async ({ data, router, render, app }) => {
  data.setPreferences(factory.preferences({ stacks: { autoStackRawJpeg: true } }));
  await router.goto(Route.userSettings());
  await render(Page, load);
  await app.settings.section('stacks_settings').click();

  await expect.element(app.settings.switch('stack_raw_jpeg_automatically')).toBeChecked();
});

test('stacks the existing raw and jpeg pairs', async ({ router, render, settle, api, app }) => {
  await router.goto(Route.userSettings());
  await render(Page, load);
  await app.settings.section('stacks_settings').click();

  await page.getByRole('button', { name: 'stack_raw_jpeg_existing', exact: true }).click();
  await settle();

  expect(api.stackRawJpegPairs).toHaveBeenCalledWith({});
  expect(api.updateMyPreferences).not.toHaveBeenCalled();
  await expect.element(app.toast('stack_raw_jpeg_queued')).toBeVisible();
});

test('says so when stacking the existing pairs fails', async ({ router, render, settle, api, app, logger }) => {
  api.on({ stackRawJpegPairs: () => ({ status: 500, json: { message: 'Server error', statusCode: 500 } }) });
  await router.goto(Route.userSettings());
  await render(Page, load);
  await app.settings.section('stacks_settings').click();

  await page.getByRole('button', { name: 'stack_raw_jpeg_existing', exact: true }).click();
  await settle();

  expect(api.stackRawJpegPairs).toHaveBeenCalledWith({});
  expect(logger.error).toHaveBeenCalledWith(/handleError/);
  await expect.element(app.toast(/Server error/)).toBeVisible();
});

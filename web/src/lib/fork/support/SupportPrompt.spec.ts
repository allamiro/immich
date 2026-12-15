import SupportPrompt from '#lib/fork/support/SupportPrompt.svelte';
import { supportUrl } from '#lib/fork/support/support.ts';
import { test } from '#test/unit/fixtures.ts';
import type { PageComponent } from '#test/unit/mocks/mock.ts';
import { expect } from 'vitest';
import { page } from 'vitest/browser';

const prompt = SupportPrompt as unknown as PageComponent;
const noData = () => Promise.resolve();

const supportLink = () => page.getByRole('link', { name: /support_fork_button/ });
const panelTitle = () => page.getByRole('heading', { name: 'support_fork_button' });

const daysFromNow = (isoDate = '') => (new Date(isoDate).getTime() - Date.now()) / 86_400_000;

test('links to the donation page in a new tab', async ({ render }) => {
  await render(prompt, noData);

  await expect.element(supportLink()).toHaveAttribute('href', supportUrl);
  await expect.element(supportLink()).toHaveAttribute('target', '_blank');
  await expect.element(supportLink()).toHaveAttribute('rel', 'noopener noreferrer');
});

test('explains the donation when the link is hovered', async ({ render }) => {
  await render(prompt, noData);

  await supportLink().hover();

  await expect.element(panelTitle()).toBeVisible();
  await expect.element(page.getByText('support_fork_panel_info_2')).toBeVisible();
  const donate = page.getByRole('link', { name: 'support_fork_donate' });
  await expect.element(donate).toHaveAttribute('href', supportUrl);
  await expect.element(donate).toHaveAttribute('target', '_blank');
});

test('hides the prompt for good', async ({ render, api, settle }) => {
  await render(prompt, noData);
  await supportLink().hover();

  await page.getByRole('button', { name: 'purchase_button_never_show_again' }).click();
  await settle();

  const [{ body }] = api.updateMyPreferences.calls;
  expect(api.updateMyPreferences).toHaveBeenCalledWith({ body });
  expect(daysFromNow(body.purchase?.hideBuyButtonUntil)).toBeGreaterThan(36_000);
  await expect.element(panelTitle()).not.toBeInTheDocument();
});

test('hides the prompt for 30 days', async ({ render, api, settle }) => {
  await render(prompt, noData);
  await supportLink().hover();

  await page.getByRole('button', { name: 'purchase_button_reminder' }).click();
  await settle();

  const [{ body }] = api.updateMyPreferences.calls;
  expect(api.updateMyPreferences).toHaveBeenCalledWith({ body });
  expect(Math.round(daysFromNow(body.purchase?.hideBuyButtonUntil))).toBe(30);
});

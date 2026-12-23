import SupportPrompt from '#lib/fork/support/SupportPrompt.svelte';
import { supportUrl } from '#lib/fork/support/support.ts';
import { test } from '#test/unit/fixtures.ts';
import type { PageComponent } from '#test/unit/mocks/mock.ts';
import { beforeEach, expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../../app.css';

const prompt = SupportPrompt as unknown as PageComponent;
const noData = () => Promise.resolve();

const supportLink = () => page.getByRole('link', { name: /support_fork_button/ });
const panelTitle = () => page.getByRole('heading', { name: 'support_fork_button' });

const daysFromNow = (isoDate = '') => (new Date(isoDate).getTime() - Date.now()) / 86_400_000;

beforeEach(async () => {
  await page.viewport(1440, 900);
  await userEvent.unhover(document.body);
});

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
  expect(body.purchase?.hideBuyButtonUntil).toMatch(/^2124-/);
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

test('leaves the focus on the link when the panel opens', async ({ render }) => {
  await render(prompt, noData);

  await userEvent.tab();

  await expect.element(panelTitle()).toBeVisible();
  await expect.element(supportLink()).toHaveFocus();
});

test('keeps the panel open while the keyboard moves through it', async ({ render }) => {
  await render(prompt, noData);

  await userEvent.tab();
  await expect.element(panelTitle()).toBeVisible();
  await userEvent.tab();
  await expect.element(page.getByRole('button', { name: 'close' })).toHaveFocus();
  await userEvent.tab();
  await expect.element(page.getByRole('link', { name: 'support_fork_donate' })).toHaveFocus();
  await userEvent.tab();
  await new Promise((resolve) => setTimeout(resolve, 400));

  await expect.element(page.getByRole('button', { name: 'purchase_button_never_show_again' })).toHaveFocus();
  await expect.element(page.getByRole('dialog', { name: 'support_fork_button' })).toBeVisible();
});

test('moves the keyboard on from the last button to what follows the link', async ({ render }) => {
  await render(prompt, noData);
  const next = document.createElement('button');
  next.textContent = 'next';
  supportLink().element().after(next);
  await userEvent.tab();
  await expect.element(panelTitle()).toBeVisible();

  await userEvent.tab();
  await expect.element(page.getByRole('button', { name: 'close' })).toHaveFocus();
  await userEvent.tab({ shift: true });
  await expect.element(supportLink()).toHaveFocus();
  for (let step = 0; step < 4; step++) {
    await userEvent.tab();
  }
  await expect.element(page.getByRole('button', { name: 'purchase_button_reminder' })).toHaveFocus();
  await userEvent.tab();

  await expect.element(page.getByRole('button', { name: 'next' })).toHaveFocus();
  await expect.element(panelTitle()).not.toBeInTheDocument();
  next.remove();
});

test('closes the panel with Escape and returns to the link', async ({ render }) => {
  await render(prompt, noData);
  await userEvent.tab();
  await expect.element(panelTitle()).toBeVisible();
  await userEvent.tab();
  await expect.element(page.getByRole('button', { name: 'close' })).toHaveFocus();

  await userEvent.keyboard('{Escape}');

  await expect.element(panelTitle()).not.toBeInTheDocument();
  await expect.element(supportLink()).toHaveFocus();
});

test('closes the panel after the keyboard leaves it', async ({ render }) => {
  await render(prompt, noData);
  await userEvent.tab();
  await expect.element(panelTitle()).toBeVisible();

  await userEvent.tab({ shift: true });

  await expect.element(panelTitle()).not.toBeInTheDocument();
});

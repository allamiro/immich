import { expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import OnboardingMobileApp from './OnboardingMobileApp.svelte';

test('offers the app stores but no Obtainium configurator', async () => {
  await render(OnboardingMobileApp);

  await expect.element(page.getByRole('button', { name: 'app_stores' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'obtainium_configurator' })).not.toBeInTheDocument();
});

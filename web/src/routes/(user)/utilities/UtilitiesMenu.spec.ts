import { expect, test } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import UtilitiesMenu from './UtilitiesMenu.svelte';

test('offers the app download links but no Obtainium configurator', async () => {
  await render(UtilitiesMenu);

  await expect.element(page.getByRole('button', { name: 'app_download_links' })).toBeVisible();
  await expect.element(page.getByRole('button', { name: 'obtainium_configurator' })).not.toBeInTheDocument();
});

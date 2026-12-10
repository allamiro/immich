import AssetMoveDuplicatesModal from '#lib/modals/AssetMoveDuplicatesModal.svelte';
import { test } from '#test/unit/fixtures.ts';
import { init, register, waitLocale } from 'svelte-i18n';
import { beforeAll, describe, expect, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';

beforeAll(async () => {
  await init({ fallbackLocale: 'en-US' });
  register('en-US', () => import('#i18n/en.json'));
  await waitLocale('en-US');
});

const button = (name: string) => page.getByRole('button', { name, exact: true });

describe('AssetMoveDuplicatesModal', () => {
  test('offers to move all or skip when some assets are already in the album', async () => {
    const onClose = vi.fn();
    await render(AssetMoveDuplicatesModal, { albumName: 'Trip', duplicateCount: 2, totalCount: 5, onClose });

    await expect.element(page.getByText('2 assets are already in Trip')).toBeVisible();
    await expect
      .element(page.getByText('Move all takes them out of this album as well. Skip these leaves them in both albums.'))
      .toBeVisible();
    await expect.element(button('Cancel')).toBeVisible();
    await expect.element(button('Skip these')).toBeVisible();

    await button('Move all').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith('all');
  });

  test('skips the assets that are already in the album', async () => {
    const onClose = vi.fn();
    await render(AssetMoveDuplicatesModal, { albumName: 'Trip', duplicateCount: 1, totalCount: 3, onClose });

    await expect.element(page.getByText('1 asset is already in Trip')).toBeVisible();
    await expect
      .element(page.getByText('Move all takes it out of this album as well. Skip it leaves it in both albums.'))
      .toBeVisible();

    await button('Skip it').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith('skip');
  });

  test('cancels without a choice', async () => {
    const onClose = vi.fn();
    await render(AssetMoveDuplicatesModal, { albumName: 'Trip', duplicateCount: 1, totalCount: 3, onClose });

    await button('Cancel').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith();
  });

  test('offers to remove from this album or keep both when every asset is already in the album', async () => {
    const onClose = vi.fn();
    await render(AssetMoveDuplicatesModal, { albumName: 'Trip', duplicateCount: 3, totalCount: 3, onClose });

    await expect.element(page.getByText('All 3 assets are already in Trip')).toBeVisible();
    await expect.element(page.getByText('Remove them from this album, or keep them in both albums.')).toBeVisible();
    await expect.element(button('Move all')).not.toBeInTheDocument();

    await button('Remove').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith('all');
  });

  test('keeps a single asset in both albums', async () => {
    const onClose = vi.fn();
    await render(AssetMoveDuplicatesModal, { albumName: 'Trip', duplicateCount: 1, totalCount: 1, onClose });

    await expect.element(page.getByText('This asset is already in Trip')).toBeVisible();
    await expect.element(page.getByText('Remove it from this album, or keep it in both albums.')).toBeVisible();

    await button('Keep both').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith();
  });
});

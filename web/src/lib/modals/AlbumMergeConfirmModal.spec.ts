import AlbumMergeConfirmModal from '#lib/modals/AlbumMergeConfirmModal.svelte';
import { test } from '#test/unit/fixtures.ts';
import { init, register, waitLocale } from 'svelte-i18n';
import { beforeAll, describe, expect, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';

beforeAll(async () => {
  await init({ fallbackLocale: 'en-US' });
  register('en-US', () => import('#i18n/en.json'));
  await waitLocale('en-US');
});

const button = (name: string) => page.getByRole('button', { name, exact: true });

describe('AlbumMergeConfirmModal', () => {
  test('names both albums, the asset count and the deletion of the source album', async () => {
    const onClose = vi.fn();
    await render(AlbumMergeConfirmModal, { sourceName: 'Holiday', targetName: 'Trip', assetCount: 12, onClose });

    await expect.element(page.getByText('Merge into Trip?')).toBeVisible();
    await expect.element(page.getByText('All 12 assets in Holiday move to Trip.')).toBeVisible();
    await expect
      .element(
        page.getByText(
          "Then Holiday is deleted, which can't be undone. The assets stay in your library and in their other albums.",
        ),
      )
      .toBeVisible();
  });

  test('speaks of the one asset when the album has one', async () => {
    await render(AlbumMergeConfirmModal, {
      sourceName: 'Holiday',
      targetName: 'Trip',
      assetCount: 1,
      onClose: vi.fn(),
    });

    await expect.element(page.getByText('The 1 asset in Holiday moves to Trip.')).toBeVisible();
  });

  test('focuses Cancel when it opens, so Enter does not merge', async () => {
    const onClose = vi.fn();
    await render(AlbumMergeConfirmModal, { sourceName: 'Holiday', targetName: 'Trip', assetCount: 3, onClose });

    await expect.element(button('Cancel')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
  });

  test('confirms with Merge', async () => {
    const onClose = vi.fn();
    await render(AlbumMergeConfirmModal, { sourceName: 'Holiday', targetName: 'Trip', assetCount: 3, onClose });

    await button('Merge').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith(true);
  });

  test('closes without merging on Cancel', async () => {
    const onClose = vi.fn();
    await render(AlbumMergeConfirmModal, { sourceName: 'Holiday', targetName: 'Trip', assetCount: 3, onClose });

    await button('Cancel').click();
    expect(onClose).toHaveBeenCalledExactlyOnceWith(false);
  });
});

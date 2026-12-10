import PersonSidePanel from '#lib/components/faces-page/PersonSidePanel.svelte';
import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AssetTypeEnum } from '@immich/sdk';
import { expect } from 'vitest';
import { page } from 'vitest/browser';

const openFacePicker = async (data: MockData, settle: () => Promise<unknown>) => {
  const alice = factory.person({ name: 'Alice' });
  const bob = factory.person({ name: 'Bob' });
  const asset = factory.asset();
  const face = factory.face({ person: alice });
  data
    .addAssets(asset)
    .addPeople([alice, bob])
    .addFaces(asset.id, [face, factory.face({ person: bob })]);

  await renderWithTooltips(PersonSidePanel, {
    assetId: asset.id,
    assetType: AssetTypeEnum.Image,
    onClose: () => {},
    onRefresh: () => {},
  });
  await settle();
  await page.getByRole('button', { name: 'select_new_face' }).first().click();
  await settle();

  return face;
};

test('keeps the edited face highlighted while the face picker is open', async ({ data, settle }) => {
  assetViewerManager.clearHighlightedFaces();
  const face = await openFacePicker(data, settle);

  expect(assetViewerManager.highlightedFaces.map(({ id }) => id)).toEqual([face.id]);
});

test('clears the highlighted face when the face picker is closed with Escape', async ({ data, settle }) => {
  assetViewerManager.clearHighlightedFaces();
  await openFacePicker(data, settle);

  dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await settle();

  expect(assetViewerManager.highlightedFaces).toEqual([]);
});

test('keeps the edited face highlighted when another face card gets focus', async ({ data, settle }) => {
  assetViewerManager.clearHighlightedFaces();
  const face = await openFacePicker(data, settle);

  document.querySelector<HTMLElement>('[role="button"][tabindex="1"]')!.focus();
  await settle();

  expect(assetViewerManager.highlightedFaces.map(({ id }) => id)).toEqual([face.id]);
});

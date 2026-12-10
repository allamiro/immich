import PersonSidePanel from '#lib/components/faces-page/PersonSidePanel.svelte';
import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
import type { MockData } from '#test/common/data.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AssetTypeEnum } from '@immich/sdk';
import { expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';

const openFacePicker = async (data: MockData, settle: () => Promise<unknown>) => {
  const alice = factory.person({ name: 'Alice' });
  const asset = factory.asset();
  const face = factory.face({ person: alice });
  data.addAssets(asset).addPeople(alice).addFaces(asset.id, face);

  await renderWithTooltips(PersonSidePanel, {
    assetId: asset.id,
    assetType: AssetTypeEnum.Image,
    onClose: () => {},
    onRefresh: () => {},
  });
  await settle();
  await page.getByRole('button', { name: 'select_new_face' }).click();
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

  await userEvent.keyboard('{Escape}');
  await settle();

  expect(assetViewerManager.highlightedFaces).toEqual([]);
});

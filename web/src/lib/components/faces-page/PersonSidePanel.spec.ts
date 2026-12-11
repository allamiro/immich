import PersonSidePanel from '#lib/components/faces-page/PersonSidePanel.svelte';
import { assetViewerManager } from '#lib/managers/asset-viewer-manager.svelte.ts';
import type { MockApi } from '#test/common/dispatcher.ts';
import { factory } from '#test/unit/factories.ts';
import { test } from '#test/unit/fixtures.ts';
import { renderWithTooltips } from '#test/unit/helpers.ts';
import { AssetTypeEnum, type AssetFaceResponseDto } from '@immich/sdk';
import { expect } from 'vitest';
import { page, userEvent } from 'vitest/browser';

const createFace = (name: string): AssetFaceResponseDto => ({
  id: crypto.randomUUID(),
  imageWidth: 4000,
  imageHeight: 3000,
  boundingBoxX1: 1000,
  boundingBoxY1: 800,
  boundingBoxX2: 1600,
  boundingBoxY2: 1500,
  person: factory.person({ name }),
});

const openFacePicker = async (api: MockApi, settle: () => Promise<unknown>) => {
  const asset = factory.asset();
  const face = createFace('Alice');
  api.on({ getFaces: () => ({ json: [face, createFace('Bob')] }) });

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

test('keeps the edited face highlighted while the face picker is open', async ({ api, settle }) => {
  assetViewerManager.clearHighlightedFaces();
  const face = await openFacePicker(api, settle);

  expect(assetViewerManager.highlightedFaces.map(({ id }) => id)).toEqual([face.id]);
});

test('keeps the edited face highlighted when another face card gets focus', async ({ api, settle }) => {
  assetViewerManager.clearHighlightedFaces();
  const face = await openFacePicker(api, settle);

  document.querySelector<HTMLElement>('[role="button"][tabindex="1"]')!.focus();
  await settle();

  expect(assetViewerManager.highlightedFaces.map(({ id }) => id)).toEqual([face.id]);
});

test('clears the highlighted face when the face picker is closed with Escape', async ({ api, settle }) => {
  assetViewerManager.clearHighlightedFaces();
  await openFacePicker(api, settle);

  await userEvent.keyboard('{Escape}');
  await settle();

  expect(assetViewerManager.highlightedFaces).toEqual([]);
});

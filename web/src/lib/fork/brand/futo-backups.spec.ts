import mark from '#lib/fork/brand/assets/mark.svg';
import { productLogoAlt, resolveBrandId, transformBrandCode, type BrandFiles } from '#lib/fork/brand/brand.ts';
import { modalManager as futoModalManager } from '#lib/fork/brand/futo-ui.ts';
import { UpsellModal } from '@futo-org/backups-orchestrator-ui';
import { ConfirmModal, modalManager } from '@immich/ui';
import { expect } from 'vitest';
import upstreamMark from '/node_modules/@immich/ui/dist/assets/immich-logo.svg';

const futoFile =
  '/app/node_modules/@futo-org/backups-orchestrator-ui/dist/components/onboarding/upsell/UpsellModal.svelte';
const appFile = '/app/src/lib/components/shared-components/side-bar/BottomInfo.svelte';

const files: BrandFiles = {
  brandAsset: (file) => `/fork/assets/${file}`,
  upstreamLogoComponent: '/fork/UpstreamLogo.svelte',
  upstreamBrandModule: '/fork/upstream-brand.ts',
  futoUiShim: '/fork/futo-ui.ts',
};

const logos = () =>
  [...document.querySelectorAll('img')].map((img) => ({ src: img.getAttribute('src'), alt: img.getAttribute('alt') }));

describe('FUTO Backups', () => {
  const opened: Array<{ close: () => Promise<void> | void }> = [];

  afterEach(async () => {
    for (const modal of opened.splice(0)) {
      await modal.close();
    }
  });

  it('gets the @immich/ui shim only for its own files', () => {
    expect(resolveBrandId('@immich/ui', futoFile, files)).toBe('/fork/futo-ui.ts');
    expect(resolveBrandId('@immich/ui', appFile, files)).toBeNull();
  });

  it('is never transformed', () => {
    expect(transformBrandCode('<script lang="ts"></script><img alt="Immich logo" />', futoFile, files)).toBeNull();
  });

  it('shows upstream logos in the modals it opens', async () => {
    opened.push(futoModalManager.open(UpsellModal, { onGetStarted: () => {}, onLearnMore: () => {} }));
    await expect.poll(() => logos().length).toBeGreaterThanOrEqual(1);
    for (const logo of logos()) {
      expect(logo).toEqual({ src: upstreamMark, alt: 'Immich logo' });
    }
  });

  it('shows the upstream logo in the dialogs it asks for', async () => {
    opened.push(futoModalManager.open(ConfirmModal, { prompt: 'Remove?' }));
    await expect.poll(() => logos().length).toBe(1);
    expect(logos()).toEqual([{ src: upstreamMark, alt: 'Immich logo' }]);
  });

  it("leaves the app's own dialogs on the fork logo", async () => {
    opened.push(modalManager.open(ConfirmModal, { prompt: 'Remove?' }));
    await expect.poll(() => logos().length).toBe(1);
    expect(logos()).toEqual([{ src: mark, alt: productLogoAlt }]);
  });
});

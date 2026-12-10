import lockupDark from '#lib/fork/brand/assets/lockup-dark.svg';
import lockupLight from '#lib/fork/brand/assets/lockup-light.svg';
import mark from '#lib/fork/brand/assets/mark.svg';
import stackedDark from '#lib/fork/brand/assets/stacked-dark.svg';
import stackedLight from '#lib/fork/brand/assets/stacked-light.svg';
import {
  brandAssets,
  brandLogoComponent,
  documentTitle,
  keepUpstreamLogoInSupporterBadge,
  productLogoAlt,
  upstreamLogoFiles,
} from '#lib/fork/brand/brand.ts';
import {
  immichFutoDark,
  immichFutoLight,
  immichLogo,
  immichLogoInlineDark,
  immichLogoInlineLight,
  immichLogoStackedDark,
  immichLogoStackedLight,
} from '@immich/ui';
import { describe, expect, it } from 'vitest';
import upstreamFutoDark from '/node_modules/@immich/ui/dist/assets/immich-logo-futo-dark.svg';
import upstreamFutoLight from '/node_modules/@immich/ui/dist/assets/immich-logo-futo-light.svg';

const shippedLogoFiles = Object.keys(import.meta.glob('/node_modules/@immich/ui/dist/assets/immich-logo*.svg')).map(
  (path) => path.split('/').at(-1),
);

const logoComponentPath = '/node_modules/@immich/ui/dist/components/Logo/Logo.svelte';
const supporterBadgePath = '/node_modules/@immich/ui/dist/components/SupporterBadge/SupporterBadge.svelte';
const uiComponents = import.meta.glob<string>(
  [
    '/node_modules/@immich/ui/dist/components/Logo/Logo.svelte',
    '/node_modules/@immich/ui/dist/components/SupporterBadge/SupporterBadge.svelte',
  ],
  { query: '?raw', import: 'default', eager: true },
);

describe('Allamiro Photos branding', () => {
  it('replaces or deliberately keeps every logo file that @immich/ui ships', () => {
    expect(shippedLogoFiles.length).toBeGreaterThan(0);
    for (const file of shippedLogoFiles) {
      expect([...Object.keys(brandAssets), ...upstreamLogoFiles]).toContain(file);
    }
  });

  it.each([
    ['icon', immichLogo, mark],
    ['inline light', immichLogoInlineLight, lockupLight],
    ['inline dark', immichLogoInlineDark, lockupDark],
    ['stacked light', immichLogoStackedLight, stackedLight],
    ['stacked dark', immichLogoStackedDark, stackedDark],
  ])('serves the fork %s logo', (_, upstream, fork) => {
    expect(upstream).toBe(fork);
  });

  it.each([
    ['light', immichFutoLight, upstreamFutoLight],
    ['dark', immichFutoDark, upstreamFutoDark],
  ])("keeps FUTO's %s logo", (_, served, upstream) => {
    expect(served).toBe(upstream);
  });

  it('names the fork in the Logo component unless it renders for upstream', () => {
    const branded = brandLogoComponent(uiComponents[logoComponentPath], '/fork/upstream-brand.ts');
    expect(branded).toContain('import { isUpstreamBrand, upstreamLogo } from "/fork/upstream-brand.ts";');
    expect(branded).toContain(`alt={upstreamBrand ? "Immich logo" : "${productLogoAlt}"}`);
    expect(branded).toContain('upstreamBrand ? upstreamLogo(variant, themeManager.value)');
  });

  it('fails loudly when the Logo component changes', () => {
    expect(() => brandLogoComponent('<img alt="Logo" />', '/fork/upstream-brand.ts')).toThrow(
      'not found in the @immich/ui Logo component',
    );
  });

  it("gives the @immich/ui supporter badge Immich's own logo", () => {
    const kept = keepUpstreamLogoInSupporterBadge(uiComponents[supporterBadgePath], '/fork/UpstreamLogo.svelte');
    expect(kept).toContain(`import Logo from "/fork/UpstreamLogo.svelte";`);
    expect(kept).not.toContain('../Logo/Logo.svelte');
  });

  it('fails loudly when the supporter badge stops importing the Logo component', () => {
    expect(() => keepUpstreamLogoInSupporterBadge('<div></div>', '/fork/UpstreamLogo.svelte')).toThrow(
      'SupporterBadge',
    );
  });

  it.each([
    [undefined, 'Web - Allamiro Photos'],
    ['', 'Web - Allamiro Photos'],
    ['Photos', 'Photos - Allamiro Photos'],
    ['Allamiro Photos', 'Allamiro Photos'],
  ])('titles the page %j as %s', (title, expected) => {
    expect(documentTitle(title)).toBe(expected);
  });
});

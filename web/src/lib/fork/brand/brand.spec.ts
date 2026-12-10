import lockupDark from '#lib/fork/brand/assets/lockup-dark.svg';
import lockupLight from '#lib/fork/brand/assets/lockup-light.svg';
import mark from '#lib/fork/brand/assets/mark.svg';
import stackedDark from '#lib/fork/brand/assets/stacked-dark.svg';
import stackedLight from '#lib/fork/brand/assets/stacked-light.svg';
import { brandAssets, brandLogoComponent, documentTitle, productLogoAlt } from '#lib/fork/brand/brand.ts';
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

const upstreamLogoFiles = Object.keys(import.meta.glob('/node_modules/@immich/ui/dist/assets/immich-logo*.svg')).map(
  (path) => path.split('/').at(-1),
);

const [upstreamLogoComponent] = Object.values(
  import.meta.glob<string>('/node_modules/@immich/ui/dist/components/Logo/Logo.svelte', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
);

describe('Allamiro Photos branding', () => {
  it('replaces every logo file that @immich/ui ships', () => {
    expect(upstreamLogoFiles.length).toBeGreaterThan(0);
    for (const file of upstreamLogoFiles) {
      expect(Object.keys(brandAssets)).toContain(file);
    }
  });

  it.each([
    ['icon', immichLogo, mark],
    ['inline light', immichLogoInlineLight, lockupLight],
    ['inline dark', immichLogoInlineDark, lockupDark],
    ['stacked light', immichLogoStackedLight, stackedLight],
    ['stacked dark', immichLogoStackedDark, stackedDark],
    ['futo light', immichFutoLight, stackedLight],
    ['futo dark', immichFutoDark, stackedDark],
  ])('serves the fork %s logo', (_, upstream, fork) => {
    expect(upstream).toBe(fork);
  });

  it('names the fork in the Logo component alt text', () => {
    expect(upstreamLogoComponent).toBeDefined();
    const branded = brandLogoComponent(upstreamLogoComponent);
    expect(branded).toContain(`alt="${productLogoAlt}"`);
    expect(branded).not.toContain('Immich logo');
  });

  it.each([
    [undefined, 'Web - Allamiro Photos'],
    ['', 'Web - Allamiro Photos'],
    ['Photos', 'Photos - Allamiro Photos'],
    ['Allamiro Photos', 'Allamiro Photos'],
  ])('titles the page %j as %s', (title, expected) => {
    expect(documentTitle(title)).toBe(expected);
  });

  it('fails loudly when the Logo component changes its alt text', () => {
    expect(() => brandLogoComponent('<img alt="Logo" />')).toThrow('Immich logo');
  });
});

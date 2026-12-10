import { brandAssets, brandLogoComponent, keepUpstreamLogoInSupporterBadge } from '#lib/fork/brand/brand.ts';
import type { Plugin } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const uiAsset = /[/\\]@immich[/\\]ui[/\\]dist[/\\]assets[/\\]([^/\\?]+)(\?.*)?$/;
const uiLogoComponent = /[/\\]@immich[/\\]ui[/\\]dist[/\\]components[/\\]Logo[/\\]Logo\.svelte$/;
const uiSupporterBadge = /[/\\]@immich[/\\]ui[/\\]dist[/\\]components[/\\]SupporterBadge[/\\]SupporterBadge\.svelte$/;
const dependency = /[/\\]node_modules[/\\]/;
const upstreamLogoComponent = fileURLToPath(new URL('UpstreamLogo.svelte', import.meta.url));

const toBrandAsset = (id: string) => {
  const match = uiAsset.exec(id);
  const replacement = match ? brandAssets[match[1]] : undefined;
  if (!match || !replacement) {
    return null;
  }

  return fileURLToPath(new URL(`assets/${replacement}`, import.meta.url)) + (match[2] ?? '');
};

export const forkBrand = (): Plugin => ({
  name: 'fork:brand',
  enforce: 'pre',
  resolveId(source, importer) {
    if (!importer || !dependency.test(importer) || !source.includes('immich-logo')) {
      return null;
    }

    const [file] = importer.split('?', 1);
    return toBrandAsset(path.isAbsolute(source) ? source : path.resolve(path.dirname(file), source));
  },
  transform(code, id) {
    if (uiLogoComponent.test(id)) {
      return { code: brandLogoComponent(code), map: null };
    }

    if (uiSupporterBadge.test(id)) {
      return { code: keepUpstreamLogoInSupporterBadge(code, upstreamLogoComponent), map: null };
    }

    return null;
  },
});

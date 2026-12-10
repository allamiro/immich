import { resolveBrandId, transformBrandCode, type BrandFiles } from '#lib/fork/brand/brand.ts';
import type { Plugin } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const brandFile = (file: string) => fileURLToPath(new URL(file, import.meta.url));

const files: BrandFiles = {
  brandAsset: (file) => brandFile(`assets/${file}`),
  upstreamLogoComponent: brandFile('UpstreamLogo.svelte'),
  upstreamBrandModule: brandFile('upstream-brand.ts'),
  futoUiShim: brandFile('futo-ui.ts'),
};

export const forkBrand = (): Plugin => ({
  name: 'fork:brand',
  enforce: 'pre',
  config: () => ({
    optimizeDeps: {
      exclude: ['@immich/ui'],
      include: ['@immich/ui > svelte-highlight'],
    },
  }),
  resolveId(source, importer) {
    if (!importer) {
      return null;
    }

    const [file] = importer.split('?', 1);
    const target = source.startsWith('.') ? path.resolve(path.dirname(file), source) : source;
    return resolveBrandId(target, file, files);
  },
  transform(code, id) {
    const [file, query] = id.split('?', 2);
    if (query && !/^v=\w+$/.test(query)) {
      return null;
    }

    const branded = transformBrandCode(code, file, files);
    return branded === null ? null : { code: branded, map: null };
  },
});

import { brandLocale, type BrandOverlay } from '#lib/fork/i18n-brand/i18n-brand.ts';
import type { Plugin } from 'vite';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const overlayFile = fileURLToPath(new URL('overlay.json', import.meta.url));
export const i18nDir = realpathSync(fileURLToPath(new URL('../../../../../i18n', import.meta.url)));

const isLocaleFile = (file: string) =>
  path.extname(file) === '.json' &&
  path.basename(path.dirname(file)) === path.basename(i18nDir) &&
  realpathSync(path.dirname(file)) === i18nDir;

export const toLocale = (id: string) => {
  const [file, query] = id.split('?', 2);
  if (query || !isLocaleFile(file)) {
    return;
  }

  return path.basename(file, '.json');
};

export const forkI18nBrand = (): Plugin => ({
  name: 'fork:i18n-brand',
  enforce: 'pre',
  transform(code, id) {
    const locale = toLocale(id);
    if (!locale) {
      return null;
    }

    const overlay = JSON.parse(readFileSync(overlayFile, 'utf8')) as BrandOverlay;
    const { messages, errors } = brandLocale(locale, JSON.parse(code) as Record<string, unknown>, overlay);
    if (errors.length > 0) {
      throw new Error(`The i18n brand overlay does not fit ${locale}.json:\n${errors.join('\n')}`);
    }

    return { code: JSON.stringify(messages), map: null };
  },
});

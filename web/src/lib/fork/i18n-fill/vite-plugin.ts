import type { BrandOverlay, Messages } from '#lib/fork/i18n-brand/i18n-brand.ts';
import { i18nDir, toLocale } from '#lib/fork/i18n-brand/vite-plugin.ts';
import { fillLocale, type Fill } from '#lib/fork/i18n-fill/i18n-fill.ts';
import type { Plugin } from 'vite';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const localesDir = fileURLToPath(new URL('locales', import.meta.url));
const overlayFile = fileURLToPath(new URL('../i18n-brand/overlay.json', import.meta.url));

const readJson = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;

export const forkI18nFill = (): Plugin => ({
  name: 'fork:i18n-fill',
  enforce: 'pre',
  transform(code, id) {
    const locale = toLocale(id);
    const fillFile = path.join(localesDir, `${locale}.json`);
    if (!locale || !existsSync(fillFile)) {
      return null;
    }

    const messages = fillLocale({
      locale,
      messages: JSON.parse(code) as Messages,
      english: readJson<Messages>(path.join(i18nDir, 'en.json')),
      fill: readJson<Fill>(fillFile),
      overlay: readJson<BrandOverlay>(overlayFile),
    });

    return { code: JSON.stringify(messages), map: null };
  },
});

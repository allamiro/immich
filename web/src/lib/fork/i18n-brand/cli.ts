import { baseLocale, brandLocale, type BrandOverlay, type Messages } from '#lib/fork/i18n-brand/i18n-brand.ts';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultOverlay = fileURLToPath(new URL('overlay.json', import.meta.url));
const usage =
  'Usage: node cli.ts check <i18n dir> [overlay.json] | node cli.ts write <i18n dir> <output dir> [overlay.json]';

const readJson = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;

const readLocales = (dir: string) =>
  new Map(
    readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => [path.basename(file, '.json'), readJson<Messages>(path.join(dir, file))] as const),
  );

const brandAll = (dir: string, overlay: BrandOverlay) => {
  const locales = readLocales(dir);
  const errors: string[] = [];
  if (!locales.has(baseLocale)) {
    errors.push(`${baseLocale}.json is missing from ${dir}.`);
  }

  for (const locale of Object.keys(overlay.overrides)) {
    if (!locales.has(locale)) {
      errors.push(`${locale}: has overrides but ${locale}.json no longer exists upstream. Remove its overrides.`);
    }
  }

  const branded = new Map<string, Messages>();
  const counts = { derived: 0, overridden: 0 };
  for (const [locale, messages] of locales) {
    const result = brandLocale(locale, messages, overlay);
    errors.push(...result.errors);
    branded.set(locale, result.messages);
    const overridden = new Set(Object.keys(overlay.overrides[locale] ?? {}));
    for (const key of overlay.keys) {
      if (typeof messages[key] === 'string') {
        counts[overridden.has(key) ? 'overridden' : 'derived']++;
      }
    }
  }

  return { branded, errors, counts };
};

const report = (errors: string[]) => {
  console.error(`The i18n brand overlay does not fit upstream's translations (${errors.length} problems):`);
  for (const error of errors) {
    console.error(`  ${error}`);
  }
};

const run = ([command, dir, ...rest]: string[]) => {
  if (!dir || (command !== 'check' && command !== 'write') || (command === 'write' && !rest[0])) {
    console.error(usage);
    return 2;
  }

  const outputDir = command === 'write' ? rest.shift() : undefined;
  const overlay = readJson<BrandOverlay>(rest[0] ?? defaultOverlay);
  const { branded, errors, counts } = brandAll(dir, overlay);
  if (errors.length > 0) {
    report(errors);
    return 1;
  }

  if (outputDir) {
    rmSync(outputDir, { recursive: true, force: true });
    mkdirSync(outputDir, { recursive: true });
    for (const [locale, messages] of branded) {
      writeFileSync(path.join(outputDir, `${locale}.json`), JSON.stringify(messages, null, 2) + '\n');
    }
  }

  console.log(
    `${overlay.keys.length} keys in ${branded.size} locales name ${overlay.brand}: ${counts.derived} values derived from upstream, ${counts.overridden} from overrides.`,
  );
  return 0;
};

process.exitCode = run(process.argv.slice(2));

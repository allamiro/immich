import { baseLocale, type BrandOverlay, type Messages } from '#lib/fork/i18n-brand/i18n-brand.ts';
import { checkFill, fillLocale, type Fill, type FillSource } from '#lib/fork/i18n-fill/i18n-fill.ts';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultFillDir = fileURLToPath(new URL('.', import.meta.url));
const overlayFile = fileURLToPath(new URL('../i18n-brand/overlay.json', import.meta.url));
const usage = 'Usage: node cli.ts check <i18n dir> [fill dir] | node cli.ts write <i18n dir> <output dir> [fill dir]';

const readJson = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;

const listLocales = (dir: string) =>
  readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => path.basename(file, '.json'));

const readSources = (dir: string, fillDir: string) => {
  const upstreamLocales = new Set(listLocales(dir));
  const localesDir = path.join(fillDir, 'locales');
  const english = readJson<Messages>(path.join(dir, `${baseLocale}.json`));
  const overlay = readJson<BrandOverlay>(overlayFile);
  const sources: FillSource[] = [];
  const unknownLocales: string[] = [];
  for (const locale of listLocales(localesDir)) {
    if (!upstreamLocales.has(locale)) {
      unknownLocales.push(locale);
      continue;
    }

    const messages = readJson<Messages>(path.join(dir, `${locale}.json`));
    sources.push({ locale, messages, english, overlay, fill: readJson<Fill>(path.join(localesDir, `${locale}.json`)) });
  }

  return { sources, unknownLocales };
};

const check = (dir: string, fillDir: string) => {
  const { sources, unknownLocales } = readSources(dir, fillDir);
  const errors: string[] = [];
  let used = 0;

  for (const locale of unknownLocales) {
    console.log(`${locale}: ${locale}.json does not exist in ${dir}, so its fill file is not used and can be removed.`);
  }

  for (const source of sources) {
    const report = checkFill(source);
    errors.push(...report.errors);
    used += report.used.length;
    if (report.superseded.length > 0) {
      console.log(
        `${source.locale}: upstream now translates ${report.superseded.length} filled keys and its text is used, so they can be removed: ${report.superseded.join(', ')}`,
      );
    }
    if (report.outdated.length > 0) {
      console.log(
        `${source.locale}: the English text of ${report.outdated.length} filled keys changed, so the app shows English until they are translated again: ${report.outdated.join(', ')}`,
      );
    }
    if (report.unknown.length > 0) {
      console.log(
        `${source.locale}: ${report.unknown.length} filled keys are not in ${baseLocale}.json, so they can be removed: ${report.unknown.join(', ')}`,
      );
    }
  }

  if (errors.length > 0) {
    console.error(`The i18n fill does not fit upstream's translations (${errors.length} problems):`);
    for (const error of errors) {
      console.error(`  ${error}`);
    }
    return 1;
  }

  console.log(`${used} strings that upstream has not translated are filled in ${sources.length} locales.`);
  return 0;
};

const write = (dir: string, outputDir: string, fillDir: string) => {
  const { sources } = readSources(dir, fillDir);
  rmSync(outputDir, { recursive: true, force: true });
  mkdirSync(outputDir, { recursive: true });
  for (const locale of listLocales(dir)) {
    copyFileSync(path.join(dir, `${locale}.json`), path.join(outputDir, `${locale}.json`));
  }

  for (const source of sources) {
    writeFileSync(path.join(outputDir, `${source.locale}.json`), JSON.stringify(fillLocale(source), null, 2) + '\n');
  }

  console.log(`Filled ${sources.length} locales in ${outputDir}.`);
  return 0;
};

const run = ([command, dir, ...rest]: string[]) => {
  if (dir && command === 'check') {
    return check(dir, rest[0] ?? defaultFillDir);
  }

  if (dir && command === 'write' && rest[0]) {
    return write(dir, rest[0], rest[1] ?? defaultFillDir);
  }

  console.error(usage);
  return 2;
};

process.exitCode = run(process.argv.slice(2));

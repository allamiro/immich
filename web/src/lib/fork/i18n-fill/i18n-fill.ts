import { baseLocale, substituteBrand, type BrandOverlay, type Messages } from '#lib/fork/i18n-brand/i18n-brand.ts';
import { findShapeMismatches } from '#lib/fork/i18n-fill/icu.ts';

export type FillEntry = { english: string; value: string };

export type Fill = Record<string, FillEntry>;

export type FillSource = { locale: string; messages: Messages; english: Messages; fill: Fill; overlay: BrandOverlay };

export type FillReport = {
  errors: string[];
  used: string[];
  superseded: string[];
  outdated: string[];
  unknown: string[];
};

const hashOffset = 0x81_1c_9d_c5;
const hashPrime = 0x01_00_01_93;

export const hashEnglish = (text: string) => {
  let hash = hashOffset;
  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, hashPrime);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const isMessages = (value: unknown): value is Messages => typeof value === 'object' && value !== null;

const readMessage = (messages: Messages, key: string): string | undefined => {
  let value: unknown = messages;
  for (const part of key.split('.')) {
    value = isMessages(value) && Object.hasOwn(value, part) ? value[part] : undefined;
  }
  return typeof value === 'string' && value !== '' ? value : undefined;
};

const withMessage = (messages: Messages, [part, ...rest]: string[], value: string): Messages => {
  if (rest.length === 0) {
    return { ...messages, [part]: value };
  }

  const group = messages[part];
  return { ...messages, [part]: withMessage(isMessages(group) ? group : {}, rest, value) };
};

const canFill = ({ locale, overlay }: FillSource, key: string) =>
  locale !== baseLocale && !overlay.keepUpstreamKeys.includes(key);

export const fillLocale = (source: FillSource): Messages => {
  let filled = source.messages;
  for (const [key, { english, value }] of Object.entries(source.fill)) {
    const text = readMessage(source.english, key);
    const isMissing = readMessage(source.messages, key) === undefined;
    if (canFill(source, key) && isMissing && text !== undefined && hashEnglish(text) === english) {
      filled = withMessage(filled, key.split('.'), value);
    }
  }
  return filled;
};

const quote = (value: string) => JSON.stringify(value);

const checkEntry = ({ locale, overlay }: FillSource, key: string, entry: FillEntry, english: string): string[] => {
  if (entry.value.trim() === '') {
    return ['the translation is empty.'];
  }

  const problems: string[] = [];
  try {
    for (const mismatch of findShapeMismatches(entry.value, english, locale.replaceAll('_', '-'))) {
      problems.push(`${quote(entry.value)} ${mismatch}.`);
    }
  } catch (error) {
    problems.push(`${quote(entry.value)} is not a valid message: ${error instanceof Error ? error.message : error}.`);
  }

  if (overlay.keys.includes(key) && substituteBrand(entry.value, overlay, locale) === undefined) {
    problems.push(
      `${quote(entry.value)} has no bare ${overlay.token} that the brand overlay can replace with ${overlay.brand}.`,
    );
  }

  return problems;
};

export const checkFill = (source: FillSource): FillReport => {
  const report: FillReport = { errors: [], used: [], superseded: [], outdated: [], unknown: [] };
  if (source.locale === baseLocale) {
    report.errors.push(`${baseLocale}: is the language the others are translated from. Remove its fill file.`);
    return report;
  }

  for (const [key, entry] of Object.entries(source.fill)) {
    const id = `${source.locale}/${key}`;
    if (!canFill(source, key)) {
      report.errors.push(`${id}: is listed in keepUpstreamKeys, so it must keep upstream's text. Remove it.`);
      continue;
    }

    if (readMessage(source.messages, key) !== undefined) {
      report.superseded.push(key);
      continue;
    }

    const english = readMessage(source.english, key);
    if (english === undefined) {
      report.unknown.push(key);
      continue;
    }

    if (entry.english !== hashEnglish(english)) {
      report.outdated.push(key);
      continue;
    }

    report.errors.push(...checkEntry(source, key, entry, english).map((problem) => `${id}: ${problem}`));
    report.used.push(key);
  }

  return report;
};

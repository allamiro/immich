import { type BrandOverlay } from '#lib/fork/i18n-brand/i18n-brand.ts';
import overlay from '#lib/fork/i18n-brand/overlay.json';
import {
  checkFill,
  fillLocale,
  hashEnglish,
  type Fill,
  type FillReport,
  type FillSource,
} from '#lib/fork/i18n-fill/i18n-fill.ts';
import { findShapeMismatches, readShape } from '#lib/fork/i18n-fill/icu.ts';
import { IntlMessageFormat } from 'intl-messageformat';

type Ast = ReturnType<IntlMessageFormat['getAst']>;

const pluralCounts = [0, 1, 2, 5, 11, 21, 100];
const fills = import.meta.glob<Fill>('./locales/*.json', { eager: true, import: 'default' });
const upstreamFiles = import.meta.glob<string>('../../../../../i18n/*.json', { import: 'default', query: '?raw' });

const loadUpstream = async (locale: string) =>
  JSON.parse(await upstreamFiles[`../../../../../i18n/${locale}.json`]()) as Record<string, unknown>;

const english = await loadUpstream('en');

const testOverlay: BrandOverlay = {
  brand: 'Allamiro Photos',
  token: 'Immich',
  keys: ['welcome_to_immich'],
  keepUpstreamKeys: ['admin.backups'],
  suffixSeparators: {},
  overrides: {},
};

const testEnglish = {
  admin: { backups: 'Backups', effort: 'Effort' },
  people_count: '{count, plural, one {# person} other {# people}}',
  save: 'Save',
  welcome_to_immich: 'Welcome to Immich',
};

const entry = (text: string, value: string) => ({ english: hashEnglish(text), value });

const source = (values: Partial<FillSource>): FillSource => ({
  locale: 'pl',
  messages: {},
  english: testEnglish,
  fill: {},
  overlay: testOverlay,
  ...values,
});

const emptyReport: FillReport = { errors: [], used: [], superseded: [], outdated: [], unknown: [] };

const flatten = (messages: Record<string, unknown>, prefix = ''): [string, string][] =>
  Object.entries(messages).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[prefix + key, value] as [string, string]]
      : flatten(value as Record<string, unknown>, `${prefix}${key}.`),
  );

const englishTexts = new Map(flatten(english));

const readAst = (ast: Ast, names = new Set<string>(), tags = new Set<string>()) => {
  for (const element of ast) {
    if ('options' in element) {
      for (const option of Object.values(element.options)) {
        readAst(option.value, names, tags);
      }
    }
    if ('children' in element) {
      tags.add(element.value);
      readAst(element.children, names, tags);
    } else if (element.type !== 0 && 'value' in element) {
      names.add(element.value);
    }
  }
  return { names: [...names].sort(), tags: [...tags].sort() };
};

const sampleValues = (text: string, count: number) => {
  const { arguments: names, tags, selects } = readShape(text);
  const values: Record<string, unknown> = {};
  for (const [name, type] of names) {
    if (type === 'select') {
      values[name] = selects.get(name)?.[0];
    } else if (type === 'date' || type === 'time') {
      values[name] = new Date(0);
    } else {
      values[name] = count;
    }
  }
  for (const tag of tags) {
    values[tag] = (parts: string[]) => parts.join('');
  }
  return values;
};

describe('i18n fill', () => {
  describe(readShape.name, () => {
    it('reads the placeholders, plural forms, select options and tags', () => {
      const shape = readShape(
        "Don''t '{quote}' {name} <link>{count, plural, offset:1 =0 {none} one {# {unit}} other {'#' #}}</link> {kind, select, a {A} other {B}} {on, date, long}",
      );

      expect([...shape.arguments]).toEqual([
        ['name', 'argument'],
        ['unit', 'argument'],
        ['count', 'plural'],
        ['kind', 'select'],
        ['on', 'date'],
      ]);
      expect([...shape.tags]).toEqual(['link']);
      expect([...shape.selects]).toEqual([['kind', ['a', 'other']]]);
      expect(shape.plurals).toEqual([{ argument: 'count', type: 'plural', options: ['=0', 'one', 'other'] }]);
    });

    it.each([
      '{name',
      'name}',
      '{count, plural, one {# person}}',
      '{count, plural, other {# people}',
      '{count, unknown}',
      '<link>text',
      'text</link>',
      '<link>text</other>',
      '{count, plural, other {<b>#}}',
    ])('refuses %j', (text) => {
      expect(() => readShape(text)).toThrow('expected');
    });

    it('reads an address in angle brackets as text', () => {
      expect([...readShape('Immich <noreply@example.com>').tags]).toEqual([]);
    });

    it("reads every English text the way the app's formatter does", () => {
      for (const [key, text] of englishTexts) {
        const shape = readShape(text);

        expect({ key, names: [...shape.arguments.keys()].sort(), tags: [...shape.tags].sort() }).toEqual({
          key,
          ...readAst(new IntlMessageFormat(text, 'en', undefined, { ignoreTag: !text.includes('</') }).getAst()),
        });
      }
    });
  });

  describe(findShapeMismatches.name, () => {
    it.each([
      ['pl', '{count, plural, one {# osoba} few {# osoby} many {# osób} other {# osoby}}'],
      ['ja', '{count} 人'],
      ['ja', '{count, plural, other {# 人}}'],
      ['sr-Latn', '{count, plural, =1 {jedna osoba} other {# osoba}}'],
    ])('accepts the plural forms of %s in %j', (language, value) => {
      expect(findShapeMismatches(value, testEnglish.people_count, language)).toEqual([]);
    });

    it.each([
      ['another placeholder', '{total, plural, other {# osób}}', testEnglish.people_count, 'the placeholders total'],
      ['a plural form of another language', '{count, plural, two {#} other {#}}', testEnglish.people_count, 'form two'],
      ['another type', '{on, time}', '{on, date}', 'uses {on} as time'],
      ['a lost tag', 'wersja', '<link>version</link>', 'has the tags none'],
      ['other select options', '{a, select, x {X} other {}}', '{a, select, y {Y} other {}}', 'selects {a} by other, x'],
    ])('reports %s', (_, value, text, expected) => {
      expect(findShapeMismatches(value, text, 'pl')).toEqual([expect.stringContaining(expected)]);
    });
  });

  describe(fillLocale.name, () => {
    it('adds what upstream has not translated and keeps what it has', () => {
      const messages = fillLocale(
        source({
          messages: { admin: { other: 'Inne' }, save: 'Zapisz' },
          fill: {
            'admin.effort': entry('Effort', 'Nakład'),
            save: entry('Save', 'Zachowaj'),
            welcome_to_immich: entry('Welcome to Immich', 'Witamy w Immich'),
          },
        }),
      );

      expect(messages).toEqual({
        admin: { effort: 'Nakład', other: 'Inne' },
        save: 'Zapisz',
        welcome_to_immich: 'Witamy w Immich',
      });
    });

    it('fills a text that upstream left empty and a group that upstream does not have', () => {
      const fill = { 'admin.effort': entry('Effort', 'Nakład'), save: entry('Save', 'Zapisz') };

      expect(fillLocale(source({ messages: { save: '' }, fill }))).toEqual({
        admin: { effort: 'Nakład' },
        save: 'Zapisz',
      });
    });

    it('leaves out a translation of an older English text', () => {
      expect(fillLocale(source({ fill: { save: entry('Store', 'Zapisz') } }))).toEqual({});
    });

    it('leaves out a key that English does not have', () => {
      expect(fillLocale(source({ fill: { gone: entry('Gone', 'Nie ma') } }))).toEqual({});
    });

    it('leaves out a text that belongs to FUTO Backups', () => {
      expect(fillLocale(source({ fill: { 'admin.backups': entry('Backups', 'Kopie') } }))).toEqual({});
    });

    it('does not change English or the messages it was given', () => {
      const fill = { 'admin.effort': entry('Effort', 'Nakład') };
      const messages = { admin: {} };

      expect(fillLocale(source({ locale: 'en', messages, fill }))).toBe(messages);
      fillLocale(source({ messages, fill }));
      expect(messages).toEqual({ admin: {} });
    });
  });

  describe(checkFill.name, () => {
    it('accepts a fitting translation', () => {
      const fill = { save: entry('Save', 'Zapisz') };

      expect(checkFill(source({ fill }))).toEqual({ ...emptyReport, used: ['save'] });
    });

    it('reports a key that upstream translated since, without failing', () => {
      const fill = { save: entry('Store', '{broken') };

      expect(checkFill(source({ messages: { save: 'Zapisz' }, fill }))).toEqual({
        ...emptyReport,
        superseded: ['save'],
      });
    });

    it('reports a key whose English text changed since, without failing', () => {
      const fill = { save: entry('Store', '{broken') };

      expect(checkFill(source({ fill }))).toEqual({ ...emptyReport, outdated: ['save'] });
    });

    it('reports a key that English does not have, without failing', () => {
      const fill = { gone: entry('Gone', '{broken') };

      expect(checkFill(source({ fill }))).toEqual({ ...emptyReport, unknown: ['gone'] });
    });

    it.each<[string, Fill, string]>([
      ['an empty translation', { save: entry('Save', ' ') }, 'the translation is empty'],
      ['broken syntax', { save: entry('Save', 'Zapisz {') }, 'is not a valid message'],
      ['other placeholders', { save: entry('Save', 'Zapisz {name}') }, 'has the placeholders name'],
      ['a FUTO Backups text', { 'admin.backups': entry('Backups', 'Kopie') }, 'is listed in keepUpstreamKeys'],
      [
        'a name the brand overlay cannot replace',
        { welcome_to_immich: entry('Welcome to Immich', 'Witamy w Immichu') },
        'has no bare Immich',
      ],
    ])('fails for %s', (_, fill, expected) => {
      const { errors } = checkFill(source({ fill }));

      expect(errors).toEqual([expect.stringContaining(`pl/${Object.keys(fill)[0]}`)]);
      expect(errors[0]).toContain(expected);
    });

    it('fails for a fill of English', () => {
      expect(checkFill(source({ locale: 'en' })).errors).toHaveLength(1);
    });
  });

  describe('the filled locales', () => {
    it.each(Object.entries(fills))('formats every text in %s', (file, fill) => {
      const language = file.replace(/^.*\/(.+)\.json$/, '$1').replaceAll('_', '-');
      const problems: string[] = [];
      for (const [key, { english: hash, value }] of Object.entries(fill)) {
        const text = englishTexts.get(key);
        if (text === undefined || hashEnglish(text) !== hash) {
          continue;
        }

        const message = new IntlMessageFormat(value, language);
        for (const count of pluralCounts) {
          const result = [message.format(sampleValues(text, count))].flat().join('');
          if (result.trim() === '' || /[{}]/.test(result)) {
            problems.push(`${key} at ${count}: ${result}`);
          }
        }
      }

      expect(problems).toEqual([]);
    });
  });

  describe('the web build', () => {
    const load = async (locale: string) => {
      const { default: messages } = (await import(`#i18n/${locale}.json`)) as { default: Record<string, unknown> };
      return new Map(flatten(messages));
    };

    it.each(['de', 'fa', 'is', 'te', 'zh_Hant'])('fills only what upstream left out in %s', async (locale) => {
      const upstreamMessages = await loadUpstream(locale);
      const upstream = new Map(flatten(upstreamMessages));
      const messages = await load(locale);
      const fill = fills[`./locales/${locale}.json`];

      for (const [key, value] of messages) {
        if (overlay.keys.includes(key)) {
          expect(value).not.toContain('Immich');
        } else {
          expect([key, value]).toEqual([key, upstream.get(key) || fill[key].value]);
        }
      }
      const { used } = checkFill({ locale, messages: upstreamMessages, english, fill, overlay });
      expect(used.filter((key) => !messages.has(key))).toEqual([]);
    });

    it('names Allamiro Photos in a filled text that the brand overlay renames', async () => {
      const upstream = new Map(flatten(await loadUpstream('fa')));
      const messages = await load('fa');

      const filledNames = overlay.keys.filter((key) => !upstream.get(key) && messages.has(key));
      expect(filledNames.filter((key) => !messages.get(key)?.includes('Allamiro Photos'))).toEqual([]);
    });

    it('leaves the FUTO Backups texts to upstream', async () => {
      const upstream = new Map(flatten(await loadUpstream('te')));
      const messages = await load('te');

      for (const key of overlay.keepUpstreamKeys) {
        expect(messages.get(key)).toBe(upstream.get(key));
      }
    });
  });
});

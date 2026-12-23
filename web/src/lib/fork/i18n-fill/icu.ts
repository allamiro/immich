export type PluralShape = { argument: string; type: 'plural' | 'selectordinal'; options: string[] };

export type MessageShape = {
  arguments: Map<string, string>;
  tags: Set<string>;
  selects: Map<string, string[]>;
  plurals: PluralShape[];
};

type Cursor = { text: string; index: number };
type Scope = { insideOption: boolean; insidePlural: boolean; tag?: string };

const plainArgument = 'argument';
const formattedTypes = new Set(['number', 'date', 'time']);
const pluralTypes = new Set(['plural', 'selectordinal']);

const tagStart = /<[a-z][\w.-]*\s*\/?>/iuy;

const isPluralType = (type: string): type is PluralShape['type'] => pluralTypes.has(type);

const take = (cursor: Cursor, pattern: RegExp) => {
  const sticky = new RegExp(pattern.source, 'uy');
  sticky.lastIndex = cursor.index;
  const [match] = sticky.exec(cursor.text) ?? [''];
  cursor.index += match.length;
  return match;
};

const skipSpace = (cursor: Cursor) => take(cursor, /\s*/);

const fail = ({ text, index }: Cursor, expected: string): never => {
  throw new Error(`expected ${expected} at position ${index} of ${JSON.stringify(text)}`);
};

const expectText = (cursor: Cursor, expected: string) => {
  if (!cursor.text.startsWith(expected, cursor.index)) {
    fail(cursor, expected);
  }
  cursor.index += expected.length;
};

const skipQuoted = (cursor: Cursor, insidePlural: boolean) => {
  if (take(cursor, /''/)) {
    return;
  }

  if (take(cursor, insidePlural ? /'[#<>{}]/ : /'[<>{}]/)) {
    take(cursor, /(?:[^']|'')*'?/);
    return;
  }

  cursor.index++;
};

const readOptions = (cursor: Cursor, shape: MessageShape, insidePlural: boolean) => {
  const options: string[] = [];
  skipSpace(cursor);
  if (insidePlural && take(cursor, /offset:\s*\d+/)) {
    skipSpace(cursor);
  }

  while (cursor.text[cursor.index] !== '}') {
    const option = take(cursor, /=\d+|[^\s{}]+/) || fail(cursor, 'an option');
    skipSpace(cursor);
    expectText(cursor, '{');
    readMessage(cursor, shape, { insideOption: true, insidePlural });
    expectText(cursor, '}');
    skipSpace(cursor);
    options.push(option);
  }

  if (!options.includes('other')) {
    fail(cursor, 'the option other');
  }

  return options;
};

const readArgument = (cursor: Cursor, shape: MessageShape) => {
  expectText(cursor, '{');
  skipSpace(cursor);
  const name = take(cursor, /[^\s,{}]+/) || fail(cursor, 'an argument name');
  skipSpace(cursor);
  let type = plainArgument;

  if (take(cursor, /,/)) {
    skipSpace(cursor);
    type = take(cursor, /[a-z]+/i);
    skipSpace(cursor);

    if (isPluralType(type)) {
      expectText(cursor, ',');
      shape.plurals.push({ argument: name, type, options: readOptions(cursor, shape, true) });
    } else if (type === 'select') {
      expectText(cursor, ',');
      shape.selects.set(name, readOptions(cursor, shape, false).sort());
    } else if (formattedTypes.has(type)) {
      take(cursor, /,[^{}]+/);
    } else {
      fail(cursor, 'an argument type');
    }
  }

  expectText(cursor, '}');
  if (type !== plainArgument || !shape.arguments.has(name)) {
    shape.arguments.set(name, type);
  }
};

const startsTag = ({ text, index }: Cursor) => {
  tagStart.lastIndex = index;
  return tagStart.test(text);
};

const readTag = (cursor: Cursor, shape: MessageShape, scope: Scope) => {
  expectText(cursor, '<');
  const tag = take(cursor, /[\w.-]+/);
  skipSpace(cursor);
  shape.tags.add(tag);
  if (take(cursor, /\/>/)) {
    return;
  }

  expectText(cursor, '>');
  readMessage(cursor, shape, { ...scope, tag });
  expectText(cursor, `</${tag}>`);
};

const readMessage = (cursor: Cursor, shape: MessageShape, scope: Scope) => {
  while (cursor.index < cursor.text.length) {
    const character = cursor.text[cursor.index];
    const next = cursor.text[cursor.index + 1] ?? '';

    switch (character) {
      case "'": {
        skipQuoted(cursor, scope.insidePlural);
        break;
      }
      case '{': {
        readArgument(cursor, shape);
        break;
      }
      case '}': {
        if (scope.insideOption && !scope.tag) {
          return;
        }
        fail(cursor, scope.tag ? `</${scope.tag}>` : 'no closing brace');
        break;
      }
      case '<': {
        if (next === '/') {
          if (scope.tag) {
            return;
          }
          fail(cursor, 'no closing tag');
        } else if (startsTag(cursor)) {
          readTag(cursor, shape, scope);
        } else {
          cursor.index++;
        }
        break;
      }
      default: {
        cursor.index++;
      }
    }
  }
};

export const readShape = (text: string): MessageShape => {
  const shape: MessageShape = { arguments: new Map(), tags: new Set(), selects: new Map(), plurals: [] };
  readMessage({ text, index: 0 }, shape, { insideOption: false, insidePlural: false });
  return shape;
};

const sorted = (values: Iterable<string>) => [...values].sort();

const same = (left: Iterable<string>, right: Iterable<string>) =>
  JSON.stringify(sorted(left)) === JSON.stringify(sorted(right));

const list = (values: Iterable<string>) => sorted(values).join(', ') || 'none';

const readsAsNumber = (type: string) => type === plainArgument || type === 'number' || isPluralType(type);

export const findShapeMismatches = (value: string, english: string, language: string): string[] => {
  const problems: string[] = [];
  const translated = readShape(value);
  const original = readShape(english);

  if (!same(translated.arguments.keys(), original.arguments.keys())) {
    problems.push(
      `has the placeholders ${list(translated.arguments.keys())}, but English has ${list(original.arguments.keys())}`,
    );
  }

  for (const [name, type] of original.arguments) {
    const translatedType = translated.arguments.get(name);
    if (translatedType && translatedType !== type && !(isPluralType(type) && readsAsNumber(translatedType))) {
      problems.push(`uses {${name}} as ${translatedType}, but English uses it as ${type}`);
    }
  }

  if (!same(translated.tags, original.tags)) {
    problems.push(`has the tags ${list(translated.tags)}, but English has ${list(original.tags)}`);
  }

  for (const [name, options] of original.selects) {
    const translatedOptions = translated.selects.get(name);
    if (translatedOptions && !same(translatedOptions, options)) {
      problems.push(`selects {${name}} by ${list(translatedOptions)}, but English selects it by ${list(options)}`);
    }
  }

  for (const { argument, type, options } of translated.plurals) {
    const { pluralCategories } = new Intl.PluralRules(language, {
      type: type === 'plural' ? 'cardinal' : 'ordinal',
    }).resolvedOptions();
    const categories = new Set<string>(pluralCategories);
    for (const option of options) {
      if (!option.startsWith('=') && !categories.has(option)) {
        problems.push(`gives {${argument}} the form ${option}, which ${language} does not have`);
      }
    }
  }

  return problems;
};

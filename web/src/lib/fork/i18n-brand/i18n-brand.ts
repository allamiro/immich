export type BrandOverride = { upstream: string; value: string };

export type BrandOverlay = {
  brand: string;
  token: string;
  keys: string[];
  keepUpstreamKeys: string[];
  suffixSeparators: Record<string, string[]>;
  overrides: Record<string, Record<string, BrandOverride>>;
};

export type Messages = Record<string, unknown>;

export type BrandedLocale = { messages: Messages; errors: string[] };

export const baseLocale = 'en';

const escapeRegExp = (text: string) => text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

const separatorPatterns: Record<string, string> = { '-': String.raw`\-`, "'": "'", '’': '’', ':': ':' };

const barePattern = (token: string, keptSeparators: string[]) => {
  const attaching = Object.entries(separatorPatterns)
    .filter(([separator]) => !keptSeparators.includes(separator))
    .map(([, pattern]) => pattern);
  const suffix = attaching.length > 0 ? String.raw`|[${attaching.join('')}]\p{L}` : '';
  return new RegExp(
    String.raw`(?<![\p{Script=Latin}\p{N}_./@])${escapeRegExp(token)}(?![\p{Script=Latin}\p{N}_]${suffix}|[./][\p{Script=Latin}\p{N}])`,
    'gu',
  );
};

const namesToken = (value: string, token: string) => value.toLowerCase().includes(token.toLowerCase());

export const substituteBrand = (
  value: string,
  { brand, token, suffixSeparators }: Pick<BrandOverlay, 'brand' | 'token' | 'suffixSeparators'>,
  locale: string,
) => {
  const branded = value.replace(barePattern(token, suffixSeparators[locale] ?? []), () => brand);
  if (branded === value || namesToken(branded, token)) {
    return;
  }

  return branded;
};

const quote = (value: string) => JSON.stringify(value);

const checkOverride = (
  id: string,
  upstream: string,
  override: BrandOverride,
  { brand, token }: BrandOverlay,
): string | undefined => {
  if (override.upstream !== upstream) {
    return `${id}: upstream changed the text this override was written for, from ${quote(override.upstream)} to ${quote(upstream)}. Update the override, or remove it if replacing the name now works.`;
  }

  if (namesToken(override.value, token)) {
    return `${id}: the override ${quote(override.value)} still names ${token}.`;
  }

  const keepsUnnamedText = override.value === upstream && !namesToken(upstream, token);
  if (!keepsUnnamedText && !override.value.includes(brand)) {
    return `${id}: the override ${quote(override.value)} does not name ${brand}.`;
  }
};

export const brandLocale = (locale: string, messages: Messages, overlay: BrandOverlay): BrandedLocale => {
  const branded: Messages = { ...messages };
  const errors: string[] = [];
  const overrides = overlay.overrides[locale] ?? {};

  if (locale === baseLocale) {
    for (const key of overlay.keys) {
      if (overlay.keepUpstreamKeys.includes(key)) {
        errors.push(`${key}: is listed in keepUpstreamKeys, so it must keep upstream's text. Remove it from keys.`);
      }
    }
  }

  for (const key of Object.keys(overrides)) {
    if (!overlay.keys.includes(key)) {
      errors.push(`${locale}/${key}: has an override but is not one of the overlay's keys.`);
    }
  }

  for (const key of overlay.keys) {
    const id = `${locale}/${key}`;
    const upstream = messages[key];
    const override = overrides[key];

    if (typeof upstream !== 'string') {
      if (locale === baseLocale) {
        errors.push(
          `${id}: no longer exists in ${locale}.json upstream. Remove it from the overlay, or add the key that replaced it.`,
        );
      } else if (override) {
        errors.push(`${id}: no longer exists in ${locale}.json upstream. Remove its override.`);
      }
      continue;
    }

    if (override) {
      const error = checkOverride(id, upstream, override, overlay);
      if (error) {
        errors.push(error);
      } else {
        branded[key] = override.value;
      }
      continue;
    }

    const value = substituteBrand(upstream, overlay, locale);
    if (value === undefined) {
      errors.push(
        `${id}: ${quote(upstream)} has no bare ${overlay.token} that can be replaced with ${overlay.brand}. Add an override for this value.`,
      );
    } else {
      branded[key] = value;
    }
  }

  return { messages: branded, errors };
};

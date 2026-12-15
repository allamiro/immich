import type { FeatureCollection } from 'geojson';
import type { StyleSpecification } from 'maplibre-gl';

const servedFrom = '/fork/map/';
const themes = ['light', 'dark'] as const;
const dataFiles = ['countries.json', 'lakes.json', 'places.json'];
const glyphRanges = ['0-255', '256-511', '512-767'];
const sizeBudgetInBytes = 5 * 1024 * 1024;

type NativeHints = { glyphs: string; 'text-font': string[] };

const urlScheme = /^[a-z][\d+.a-z-]*:/i;
const hexColor = /^#[\da-f]{6}$/i;

const fetchText = async (file: string) => {
  const response = await fetch(servedFrom + file);
  expect(response.ok, `${file} is served`).toBe(true);
  return response.text();
};

const fetchSize = async (file: string) => {
  const response = await fetch(servedFrom + file);
  expect(response.ok, `${file} is served`).toBe(true);
  const content = await response.arrayBuffer();
  return content.byteLength;
};

const fetchStyle = async (theme: string) => JSON.parse(await fetchText(`${theme}.json`)) as StyleSpecification;

const stringsIn = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return [value];
  }

  if (value && typeof value === 'object') {
    return Object.values(value).flatMap((child) => stringsIn(child));
  }

  return [];
};

const withoutPalette = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return hexColor.test(value) ? 'color' : value;
  }

  if (Array.isArray(value)) {
    return value.map((child) => withoutPalette(child));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== 'name')
        .map(([key, child]) => [key, withoutPalette(child)]),
    );
  }

  return value;
};

const nativeHintsOf = (style: StyleSpecification) => (style.metadata as { 'fork:native': NativeHints })['fork:native'];

const glyphRangesOf = (names: string[]) => {
  const starts = names.flatMap((name) => [...name].map((letter) => Math.floor(letter.codePointAt(0)! / 256) * 256));
  return [...new Set(starts)].map((start) => `${start}-${start + 255}`);
};

const dataUrlsOf = (style: StyleSpecification) =>
  Object.values(style.sources).map((source) => ('data' in source ? source.data : undefined));

describe('built-in offline map', () => {
  describe.each(themes)('%s style', (theme) => {
    it('should not reference any URL with a scheme or another host', async () => {
      const strings = stringsIn(await fetchStyle(theme));

      expect(
        strings.filter((value) => urlScheme.test(value) || value.startsWith('//') || value.includes('://')),
      ).toEqual([]);
    });

    it('should need neither glyph nor sprite downloads', async () => {
      const style = await fetchStyle(theme);

      expect(style.glyphs).toBeUndefined();
      expect(style.sprite).toBeUndefined();
    });

    it('should load every source from the files shipped next to it', async () => {
      const style = await fetchStyle(theme);

      expect(new Set(dataUrlsOf(style))).toEqual(new Set(dataFiles.map((file) => servedFrom + file)));
    });

    it('should keep clear of the source and layers the asset markers use', async () => {
      const style = await fetchStyle(theme);

      expect(Object.keys(style.sources).filter((id) => id.startsWith('geojson'))).toEqual([]);
      expect(style.layers.filter((layer) => 'source' in layer && layer.source === 'geojson')).toEqual([]);
    });

    it('should draw countries, their names and cities', async () => {
      const style = await fetchStyle(theme);

      expect(style.layers.map(({ id, type }) => [id, type])).toEqual([
        ['water', 'background'],
        ['land', 'fill'],
        ['lakes', 'fill'],
        ['country-borders', 'line'],
        ['city-dots', 'circle'],
        ['city-labels', 'symbol'],
        ['country-labels', 'symbol'],
      ]);
    });
  });

  it('should differ between light and dark only in colors', async () => {
    const [light, dark] = await Promise.all(themes.map((theme) => fetchStyle(theme)));

    expect(withoutPalette(dark)).toEqual(withoutPalette(light));
    expect(dark).not.toEqual(light);
  });

  it.each(dataFiles)('should ship %s as features without any URL', async (file) => {
    const text = await fetchText(file);
    const collection = JSON.parse(text) as FeatureCollection;

    expect(collection.type).toBe('FeatureCollection');
    expect(collection.features.length).toBeGreaterThan(0);
    expect(text).not.toContain('://');
  });

  it('should label countries and cities from the places file', async () => {
    const { features } = JSON.parse(await fetchText('places.json')) as FeatureCollection;
    const namesOf = (kind: string) =>
      features.filter(({ properties }) => properties?.kind === kind).map(({ properties }) => properties?.name);

    expect(namesOf('country')).toEqual(expect.arrayContaining(['France', 'Japan', 'Brazil']));
    expect(namesOf('city')).toEqual(expect.arrayContaining(['Paris', 'Tokyo', 'Nairobi']));
  });

  it('should offer native apps glyphs for every letter of a place name, with their license', async () => {
    const [style] = await Promise.all(themes.map((theme) => fetchStyle(theme)));
    const { glyphs, 'text-font': fonts } = nativeHintsOf(style);
    const { features } = JSON.parse(await fetchText('places.json')) as FeatureCollection;
    const ranges = glyphRangesOf(features.map(({ properties }) => String(properties?.name)));

    expect(glyphs).toBe(servedFrom + 'glyphs/{fontstack}/{range}.pbf');
    expect(fonts).toEqual(['Noto Sans Regular']);
    for (const range of ranges) {
      expect(await fetchSize(`glyphs/${fonts[0]}/${range}.pbf`)).toBeGreaterThan(0);
    }
    expect(await fetchText('glyphs/OFL.txt')).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });

  it('should stay within the size budget', async () => {
    const files = [
      ...themes.map((theme) => `${theme}.json`),
      ...dataFiles,
      ...glyphRanges.map((range) => `glyphs/Noto Sans Regular/${range}.pbf`),
    ];
    const sizes = await Promise.all(files.map((file) => fetchSize(file)));

    expect(sizes.reduce((total, size) => total + size, 0)).toBeLessThan(sizeBudgetInBytes);
  });
});

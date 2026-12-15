import type { FeatureCollection } from 'geojson';
import type { StyleSpecification } from 'maplibre-gl';

const servedFrom = '/fork/map/';
const themes = ['light', 'dark'] as const;
const dataFiles = ['countries.json', 'lakes.json', 'places.json'];
const sizeBudgetInBytes = 5 * 1024 * 1024;

const urlScheme = /^[a-z][\d+.a-z-]*:/i;
const hexColor = /^#[\da-f]{6}$/i;

const fetchText = async (file: string) => {
  const response = await fetch(servedFrom + file);
  expect(response.ok, `${file} is served`).toBe(true);
  return response.text();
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

  it('should stay within the size budget', async () => {
    const files = [...themes.map((theme) => `${theme}.json`), ...dataFiles];
    const sizes = await Promise.all(files.map(async (file) => new Blob([await fetchText(file)]).size));

    expect(sizes.reduce((total, size) => total + size, 0)).toBeLessThan(sizeBudgetInBytes);
  });
});

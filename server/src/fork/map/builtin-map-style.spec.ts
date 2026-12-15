import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AdminConfigDto, defaults } from 'src/dtos/config.dto.js';
import { builtinMapStyle, isMapStyle } from 'src/fork/map/builtin-map-style.js';

const webStaticFolder = join(import.meta.dirname, '..', '..', '..', '..', 'web', 'static');

const parseMapStyles = (lightStyle: string, darkStyle: string) =>
  AdminConfigDto.schema.safeParse({ ...defaults, map: { ...defaults.map, lightStyle, darkStyle } });

describe('built-in map style', () => {
  it('should be the default light and dark map style', () => {
    expect(defaults.map).toEqual({
      enabled: true,
      lightStyle: '/fork/map/light.json',
      darkStyle: '/fork/map/dark.json',
    });
  });

  it('should not point at another host', () => {
    for (const style of Object.values(builtinMapStyle)) {
      expect(style).toMatch(/^\/(?!\/)/);
    }
  });

  it.each(Object.values(builtinMapStyle))('should name a file the web build serves: %s', (style) => {
    expect(existsSync(join(webStaticFolder, style))).toBe(true);
  });

  it('should be accepted by the admin config schema', () => {
    expect(parseMapStyles(builtinMapStyle.light, builtinMapStyle.dark).success).toBe(true);
  });

  it.each([
    'https://tiles.immich.cloud/v1/style/light.json',
    'https://tiles.lan:8443/styles/basic/style.json',
    'https://example.com/style.json?key=value',
  ])('should still accept the custom style URL %s', (url) => {
    expect(isMapStyle(url)).toBe(true);
    expect(parseMapStyles(url, url).success).toBe(true);
  });

  it.each(['', 'light', 'fork/map/light.json', '/fork/map/other.json', '/etc/passwd', '//example.com/style.json'])(
    'should reject %j, which is neither a URL nor a built-in style',
    (value) => {
      expect(isMapStyle(value)).toBe(false);

      const result = parseMapStyles(value, builtinMapStyle.dark);

      expect(result.success).toBe(false);
      expect(result.error?.issues.map(({ path }) => path.join('.'))).toEqual(['map.lightStyle']);
    },
  );
});

import z from 'zod';

export const builtinMapStyle = {
  light: '/fork/map/light.json',
  dark: '/fork/map/dark.json',
} as const;

const builtinMapStyles: string[] = Object.values(builtinMapStyle);

const isAbsoluteUrl = (value: string) => z.url().safeParse(value).success;

export const isMapStyle = (value: string) => builtinMapStyles.includes(value) || isAbsoluteUrl(value);

export const mapStyleSchema = z.string().refine(isMapStyle, {
  message: `Must be a URL or a built-in map style (${builtinMapStyles.join(', ')})`,
});

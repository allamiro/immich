import { isEqual } from 'lodash-es';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export const changedKeyPaths = (before: unknown, after: unknown, prefix = ''): string[] => {
  if (isPlainObject(before) && isPlainObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].toSorted();
    return keys.flatMap((key) => changedKeyPaths(before[key], after[key], prefix ? `${prefix}.${key}` : key));
  }

  return isEqual(before, after) ? [] : [prefix || '.'];
};

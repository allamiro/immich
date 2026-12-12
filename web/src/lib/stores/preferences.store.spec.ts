import { toSearchResultsOrder } from '#lib/stores/preferences.store.ts';
import { AssetOrder } from '@immich/sdk';

describe('toSearchResultsOrder', () => {
  it.each([
    { stored: 'asc', expected: AssetOrder.Asc },
    { stored: 'desc', expected: AssetOrder.Desc },
    { stored: 'sideways', expected: AssetOrder.Desc },
    { stored: null, expected: AssetOrder.Desc },
    { stored: 42, expected: AssetOrder.Desc },
    { stored: { order: 'asc' }, expected: AssetOrder.Desc },
  ])('reads $stored as $expected', ({ stored, expected }) => {
    expect(toSearchResultsOrder(stored)).toBe(expected);
  });
});

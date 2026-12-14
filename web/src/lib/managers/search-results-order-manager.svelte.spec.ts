import { searchResultsOrderManager } from '#lib/managers/search-results-order-manager.svelte.ts';
import { AssetOrder } from '@immich/sdk';

describe('SearchResultsOrderManager', () => {
  beforeEach(() => {
    sessionStorage.clear();
    searchResultsOrderManager.reset();
  });

  afterAll(() => {
    sessionStorage.clear();
    searchResultsOrderManager.reset();
  });

  it('defaults to newest first', () => {
    expect(searchResultsOrderManager.order).toBe(AssetOrder.Desc);
  });

  it('keeps the order in session storage', () => {
    searchResultsOrderManager.order = AssetOrder.Asc;

    expect(sessionStorage.getItem('search-results-order')).toBe(AssetOrder.Asc);
    expect(localStorage.getItem('search-results-order')).toBeNull();
    searchResultsOrderManager.reset();
    expect(searchResultsOrderManager.order).toBe(AssetOrder.Asc);
  });

  it.each(['sideways', '"asc"', '{', ''])('reads the stored value %j as newest first', (stored) => {
    sessionStorage.setItem('search-results-order', stored);
    searchResultsOrderManager.reset();

    expect(searchResultsOrderManager.order).toBe(AssetOrder.Desc);
  });

  it('stores an unknown order as newest first', () => {
    searchResultsOrderManager.order = 'sideways' as AssetOrder;

    expect(searchResultsOrderManager.order).toBe(AssetOrder.Desc);
    expect(sessionStorage.getItem('search-results-order')).toBe(AssetOrder.Desc);
  });
});

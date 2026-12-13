import { AssetOrder } from '@immich/sdk';

const ORDER_STORAGE_KEY = 'search-results-order';

class SearchResultsOrderManager {
  #order = $state(this.#storedOrder());

  get order() {
    return this.#order;
  }

  set order(value: AssetOrder) {
    this.#order = value === AssetOrder.Asc ? AssetOrder.Asc : AssetOrder.Desc;
    sessionStorage.setItem(ORDER_STORAGE_KEY, this.#order);
  }

  reset() {
    this.#order = this.#storedOrder();
  }

  #storedOrder(): AssetOrder {
    return globalThis.sessionStorage?.getItem(ORDER_STORAGE_KEY) === AssetOrder.Asc ? AssetOrder.Asc : AssetOrder.Desc;
  }
}

export const searchResultsOrderManager = new SearchResultsOrderManager();

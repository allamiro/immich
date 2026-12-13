import { SvelteSet } from 'svelte/reactivity';

class AlbumMergeManager {
  #sourceAlbumIds = new SvelteSet<string>();

  isMerging(sourceAlbumId: string) {
    return this.#sourceAlbumIds.has(sourceAlbumId);
  }

  async run<T>(sourceAlbumId: string, merge: () => Promise<T>): Promise<T | undefined> {
    if (this.#sourceAlbumIds.has(sourceAlbumId)) {
      return;
    }

    this.#sourceAlbumIds.add(sourceAlbumId);
    try {
      return await merge();
    } finally {
      this.#sourceAlbumIds.delete(sourceAlbumId);
    }
  }
}

export const albumMergeManager = new AlbumMergeManager();

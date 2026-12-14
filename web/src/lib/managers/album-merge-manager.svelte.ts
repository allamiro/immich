import { deleteAlbumIfEmptyMutation, moveAlbumAssetsInBatchesMutation } from '#lib/queries/album-move.query.ts';
import { executeMutation } from '#lib/queries/client.ts';
import { getAlbumAssetIds } from '#lib/queries/search.query.ts';
import { Route } from '#lib/route.ts';
import { announceAlbumMove } from '#lib/utils/album-move-announcer.ts';
import { handleError } from '#lib/utils/handle-error.ts';
import { getFormatter } from '#lib/utils/i18n.ts';
import type { AlbumResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import type { MessageFormatter } from 'svelte-i18n';
import { SvelteSet } from 'svelte/reactivity';
import { goto } from '$app/navigation';
import { page } from '$app/state';

export type AlbumMergeNames = { source: string; target: string };

export type AlbumMergeSteps = {
  chooseTarget: () => Promise<AlbumResponseDto | undefined>;
  confirm: (names: AlbumMergeNames, assetCount: number) => Promise<boolean>;
};

const notifySourceKept = (t: MessageFormatter, names: AlbumMergeNames, movedCount: number, title: string) => {
  const description = t('album_merge_partial_description', {
    values: { count: movedCount, source: names.source, target: names.target },
  });
  toastManager.warning({ title, description });
  announceAlbumMove(`${title} ${description}`);
};

const notifyAlbumMerged = (t: MessageFormatter, target: { id: string; name: string }, movedCount: number) => {
  const description = t('assets_merged_into_album_count', { values: { count: movedCount, album: target.name } });
  toastManager.primary(
    {
      description,
      button: { label: t('view_album'), onclick: () => goto(Route.viewAlbum({ id: target.id })) },
    },
    { timeout: 5000 },
  );
  announceAlbumMove(description);
};

const loadAssetIds = async (t: MessageFormatter, album: AlbumResponseDto) => {
  try {
    return await getAlbumAssetIds(album.id);
  } catch (error) {
    handleError(error, t('errors.error_moving_assets_to_album'));
  }
};

class AlbumMergeManager {
  #sourceAlbumIds = new SvelteSet<string>();

  isMerging(sourceAlbumId: string) {
    return this.#sourceAlbumIds.has(sourceAlbumId);
  }

  async merge(sourceAlbum: AlbumResponseDto, steps: AlbumMergeSteps): Promise<boolean> {
    if (this.#sourceAlbumIds.has(sourceAlbum.id)) {
      return false;
    }

    this.#sourceAlbumIds.add(sourceAlbum.id);
    try {
      return await this.#merge(sourceAlbum, steps);
    } finally {
      this.#sourceAlbumIds.delete(sourceAlbum.id);
    }
  }

  async #merge(sourceAlbum: AlbumResponseDto, { chooseTarget, confirm }: AlbumMergeSteps) {
    const targetAlbum = await chooseTarget();
    if (!targetAlbum) {
      return false;
    }

    const t = await getFormatter();
    const assetIds = await loadAssetIds(t, sourceAlbum);
    if (!assetIds) {
      return false;
    }

    const names = {
      source: sourceAlbum.albumName || t('unnamed_album'),
      target: targetAlbum.albumName || t('unnamed_album'),
    };
    if (!(await confirm(names, assetIds.length))) {
      return false;
    }

    const movedIds = await executeMutation(
      () => moveAlbumAssetsInBatchesMutation(),
      [{ sourceAlbumId: sourceAlbum.id, targetAlbumId: targetAlbum.id, assetIds }],
    );
    if (!movedIds) {
      return false;
    }

    const notMovedCount = assetIds.length - movedIds.length;
    if (notMovedCount > 0) {
      const title = t('assets_cannot_be_moved_to_album_count', { values: { count: notMovedCount } });
      notifySourceKept(t, names, movedIds.length, title);
      return false;
    }

    const deleted = await executeMutation(() => deleteAlbumIfEmptyMutation(), [{ id: sourceAlbum.id }]);
    if (deleted === false) {
      const title = t('album_merge_source_not_empty', { values: { album: names.source } });
      notifySourceKept(t, names, movedIds.length, title);
      return false;
    }

    notifyAlbumMerged(t, { id: targetAlbum.id, name: names.target }, movedIds.length);
    if (deleted && page.params.albumId === sourceAlbum.id) {
      await goto(Route.viewAlbum({ id: targetAlbum.id }));
    }
    return deleted === true;
  }
}

export const albumMergeManager = new AlbumMergeManager();

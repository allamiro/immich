import { authManager } from '#lib/managers/auth-manager.svelte.ts';
import { queryClient } from '#lib/queries/client.ts';
import { QueryKeys } from '#lib/queries/query-keys.ts';
import { Route } from '#lib/route.ts';
import { BulkIdErrorReason, getAlbumInfo, type AlbumResponseDto, type BulkIdResponseDto } from '@immich/sdk';
import { toastManager } from '@immich/ui';
import type { MessageFormatter } from 'svelte-i18n';
import { goto } from '$app/navigation';

const getAlbumName = async (id: string) => {
  const cached = queryClient.getQueryData<AlbumResponseDto[]>(QueryKeys.albums())?.find((album) => album.id === id);
  if (cached) {
    return cached.albumName;
  }

  try {
    const { albumName } = await queryClient.ensureQueryData({
      queryKey: QueryKeys.album({ id }),
      queryFn: () => getAlbumInfo({ ...authManager.params, id }),
    });
    return albumName;
  } catch {
    return null;
  }
};

export const notifyAddedDuplicates = async ($t: MessageFormatter, albumId: string, results: BulkIdResponseDto[]) => {
  const addedCount = results.filter(({ success }) => success).length;
  const duplicateCount = results.filter(({ error }) => error === BulkIdErrorReason.Duplicate).length;
  if (duplicateCount === 0 || addedCount + duplicateCount !== results.length) {
    return false;
  }

  const button = { label: $t('view_album'), onclick: () => goto(Route.viewAlbum({ id: albumId })) };
  if (addedCount > 0) {
    toastManager.primary(
      {
        description: $t('assets_added_to_album_skipped_count', {
          values: { added: addedCount, skipped: duplicateCount },
        }),
        button,
      },
      { timeout: 5000 },
    );
    return true;
  }

  const albumName = await getAlbumName(albumId);
  if (albumName === null) {
    return false;
  }

  toastManager.info(
    {
      title: $t('add_to_album_bottom_sheet_already_exists', { values: { album: albumName } }),
      description: $t('assets_already_in_album_nothing_changed_count', { values: { count: duplicateCount } }),
      button,
    },
    { timeout: 5000 },
  );
  return true;
};

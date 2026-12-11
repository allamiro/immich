import { AlbumRepository } from 'src/repositories/album.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { ResourceRepository } from 'src/repositories/resource.repository.js';
import { Resource } from 'src/resource-paths.js';

type LockRepositories = { album: AlbumRepository; event: EventRepository; resource: ResourceRepository };

export const removeLockedAssetFromAlbums = async (repos: LockRepositories, ownerId: string, assetId: string) => {
  const albums = await repos.album.getByAssetId(ownerId, assetId);
  await repos.album.removeAssetsFromAll([assetId]);

  await repos.album.updateThumbnails();

  for (const { id, albumUsers } of albums) {
    const userIds = albumUsers.map(({ user }) => user.id);
    repos.resource.send({ userIds, changed: [Resource.album({ id })] });
    await repos.event.emit('AlbumUpdate', { id, userIds, recipientIds: [] });
  }
};

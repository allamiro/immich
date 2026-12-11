import { Kysely } from 'kysely';
import { AssetVisibility, SharedLinkType } from 'src/enum.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { ResourceRepository } from 'src/repositories/resource.repository.js';
import { SharedLinkRepository } from 'src/repositories/shared-link.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { WebsocketRepository } from 'src/repositories/websocket.repository.js';
import { DB } from 'src/schema/index.js';
import { AssetService } from 'src/services/asset.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const setup = () => {
  const service = newMediumService(AssetService, {
    database: defaultDatabase,
    real: [AccessRepository, AlbumRepository, AssetRepository, UserRepository],
    mock: [EventRepository, JobRepository, LoggingRepository, ResourceRepository, WebsocketRepository],
  });
  service.ctx.getMock(EventRepository).emit.mockResolvedValue();
  service.ctx.getMock(JobRepository).queue.mockResolvedValue();
  service.ctx.getMock(WebsocketRepository).clientSend.mockReturnValue();
  return service;
};

const newSharedAlbumWithLink = async (ctx: ReturnType<typeof setup>['ctx']) => {
  const { album, asset, owner, sharedWith } = await ctx.newSharedAlbum();
  const { asset: otherAsset } = await ctx.newAsset({ ownerId: owner.id });
  await ctx.newAlbumAsset({ albumId: album.id, assetId: otherAsset.id });
  const { id: sharedLinkId } = await ctx.get(SharedLinkRepository).create({
    allowUpload: false,
    key: Buffer.from(factory.uuid()),
    type: SharedLinkType.Album,
    userId: owner.id,
    albumId: album.id,
  });
  const auth = factory.auth({ user: owner, session: { hasElevatedPermission: true } });
  return { album, asset, otherAsset, sharedWith, sharedLinkId, auth };
};

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(AssetService.name, () => {
  describe('update locked visibility', () => {
    it('removes a newly locked asset from its albums, so album members and album links lose it', async () => {
      const { sut, ctx } = setup();
      const access = ctx.get(AccessRepository);
      const { album, asset, otherAsset, sharedWith, sharedLinkId, auth } = await newSharedAlbumWithLink(ctx);

      await expect(access.asset.checkAlbumAccess(sharedWith.id, new Set([asset.id]))).resolves.toEqual(
        new Set([asset.id]),
      );

      await sut.update(auth, asset.id, { visibility: AssetVisibility.Locked });

      await expect(ctx.get(AlbumRepository).getAssetIds(album.id, [asset.id, otherAsset.id])).resolves.toEqual(
        new Set([otherAsset.id]),
      );
      await expect(access.asset.checkAlbumAccess(sharedWith.id, new Set([asset.id]))).resolves.toEqual(new Set());
      await expect(access.asset.checkSharedLinkAccess(sharedLinkId, new Set([asset.id]))).resolves.toEqual(new Set());
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: album.id,
        userIds: expect.arrayContaining([auth.user.id, sharedWith.id]),
        recipientIds: [],
      });
    });

    it('keeps an archived asset in its albums', async () => {
      const { sut, ctx } = setup();
      const { album, asset, auth } = await newSharedAlbumWithLink(ctx);

      await sut.update(auth, asset.id, { visibility: AssetVisibility.Archive });

      await expect(ctx.get(AlbumRepository).getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
    });

    it('leaves the asset in the same albums as the bulk update does', async () => {
      const { sut, ctx } = setup();
      const single = await newSharedAlbumWithLink(ctx);
      const bulk = await newSharedAlbumWithLink(ctx);

      await sut.update(single.auth, single.asset.id, { visibility: AssetVisibility.Locked });
      await sut.updateAll(bulk.auth, { ids: [bulk.asset.id], visibility: AssetVisibility.Locked });

      const albumRepository = ctx.get(AlbumRepository);
      await expect(albumRepository.getAssetIds(single.album.id, [single.asset.id])).resolves.toEqual(new Set());
      await expect(albumRepository.getAssetIds(bulk.album.id, [bulk.asset.id])).resolves.toEqual(new Set());
    });
  });
});

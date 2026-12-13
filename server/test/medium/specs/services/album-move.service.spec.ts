import { BadRequestException, ConflictException } from '@nestjs/common';
import { Kysely, sql } from 'kysely';
import { BulkIdErrorReason } from 'src/dtos/asset-ids.response.dto.js';
import { AlbumUserRole, AssetVisibility } from 'src/enum.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { ResourceRepository } from 'src/repositories/resource.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { WebsocketRepository } from 'src/repositories/websocket.repository.js';
import { DB } from 'src/schema/index.js';
import { AlbumMoveService } from 'src/services/album-move.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const setup = (db?: Kysely<DB>) => {
  const service = newMediumService(AlbumMoveService, {
    database: db || defaultDatabase,
    real: [AccessRepository, AlbumRepository, AssetRepository, UserRepository],
    mock: [EventRepository, LoggingRepository, ResourceRepository, WebsocketRepository],
  });
  service.ctx.getMock(EventRepository).emit.mockResolvedValue();
  service.ctx.getMock(WebsocketRepository).clientSend.mockReturnValue();
  return service;
};

const getVisibility = async (ctx: ReturnType<typeof setup>['ctx'], assetIds: string[]) => {
  const assets = await ctx.get(AssetRepository).getByIds(assetIds);
  return Object.fromEntries(assets.map(({ id, visibility }) => [id, visibility]));
};

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(AlbumMoveService.name, () => {
  describe('deleteIfEmpty', () => {
    it('should delete an empty album', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id, albumThumbnailAssetId: asset.id });

      await expect(sut.deleteIfEmpty(auth, album.id)).resolves.toBeUndefined();

      await expect(ctx.get(AlbumRepository).getById(album.id, user.id)).resolves.toBeUndefined();
      await expect(ctx.get(AssetRepository).getByIds([asset.id])).resolves.toHaveLength(1);
    });

    it('should keep an album that still has assets', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id, deletedAt: new Date() });
      const { album } = await ctx.newAlbum({ ownerId: user.id }, [asset.id]);

      await expect(sut.deleteIfEmpty(auth, album.id)).rejects.toBeInstanceOf(ConflictException);

      await expect(ctx.get(AlbumRepository).getById(album.id, user.id)).resolves.toMatchObject({ id: album.id });
      await expect(ctx.get(AlbumRepository).getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
      expect(ctx.getMock(ResourceRepository).send).not.toHaveBeenCalled();
    });

    it('should not let a shared user delete the album', async () => {
      const { sut, ctx } = setup();
      const { user: owner } = await ctx.newUser();
      const { user: editor } = await ctx.newUser();
      const { album } = await ctx.newAlbum({ ownerId: owner.id });
      await ctx.newAlbumUser({ albumId: album.id, userId: editor.id, role: AlbumUserRole.Editor });

      await expect(sut.deleteIfEmpty(factory.auth({ user: editor }), album.id)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(ctx.get(AlbumRepository).getById(album.id, owner.id)).resolves.toMatchObject({ id: album.id });
    });

    it('should not delete an album of another user', async () => {
      const { sut, ctx } = setup();
      const { user: owner } = await ctx.newUser();
      const { user: other } = await ctx.newUser();
      const { album } = await ctx.newAlbum({ ownerId: owner.id });

      await expect(sut.deleteIfEmpty(factory.auth({ user: other }), album.id)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      await expect(ctx.get(AlbumRepository).getById(album.id, owner.id)).resolves.toMatchObject({ id: album.id });
    });

    it('should keep the album when an asset is added while the deletion waits for the lock', async () => {
      const database = await getKyselyDB();
      const { sut, ctx } = setup(database);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id });

      const isWaitingForLock = async () => {
        const { rows } = await sql<{ count: number }>`
          select count(*)::int as "count" from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and query ilike '%for update%'
        `.execute(database);
        return rows[0].count > 0;
      };

      let deletion: Promise<void> | undefined;
      await database.transaction().execute(async (tx) => {
        await tx.insertInto('album_asset').values({ albumId: album.id, assetId: asset.id }).execute();
        deletion = sut.deleteIfEmpty(auth, album.id);
        await vi.waitFor(async () => expect(await isWaitingForLock()).toBe(true), { timeout: 5000, interval: 20 });
      });

      await expect(deletion).rejects.toBeInstanceOf(ConflictException);
      await expect(ctx.get(AlbumRepository).getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
    });
  });

  describe('moveAssets', () => {
    it('should move assets from the source album to the target album', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset: asset1 } = await ctx.newAsset({ ownerId: user.id });
      const { asset: asset2 } = await ctx.newAsset({ ownerId: user.id });
      const { asset: asset3 } = await ctx.newAsset({ ownerId: user.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id, albumThumbnailAssetId: asset1.id }, [
        asset1.id,
        asset2.id,
        asset3.id,
      ]);
      const { album: target } = await ctx.newAlbum({ ownerId: user.id });

      await expect(
        sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset1.id, asset2.id] }),
      ).resolves.toEqual([
        { id: asset1.id, success: true },
        { id: asset2.id, success: true },
      ]);

      const assetIds = [asset1.id, asset2.id, asset3.id];
      await expect(albumRepo.getAssetIds(source.id, assetIds)).resolves.toEqual(new Set([asset3.id]));
      await expect(albumRepo.getAssetIds(target.id, assetIds)).resolves.toEqual(new Set([asset1.id, asset2.id]));
      await expect(albumRepo.getById(source.id)).resolves.toMatchObject({ albumThumbnailAssetId: asset3.id });
      await expect(albumRepo.getById(target.id)).resolves.toMatchObject({ albumThumbnailAssetId: asset1.id });
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledTimes(2);
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: target.id,
        userIds: [user.id],
        recipientIds: [],
      });
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: source.id,
        userIds: [user.id],
        recipientIds: [],
      });
    });

    it('should remove an asset from the source album when it is already in the target album', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id }, [asset.id]);
      const { album: target } = await ctx.newAlbum({ ownerId: user.id }, [asset.id]);

      await expect(
        sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).resolves.toEqual([{ id: asset.id, success: true }]);

      await expect(albumRepo.getAssetIds(source.id, [asset.id])).resolves.toEqual(new Set());
      await expect(albumRepo.getAssetIds(target.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
    });

    it('should not move assets that are not in the source album', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id });
      const { album: target } = await ctx.newAlbum({ ownerId: user.id });

      await expect(
        sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).resolves.toEqual([{ id: asset.id, success: false, error: BulkIdErrorReason.NOT_FOUND }]);

      await expect(albumRepo.getAssetIds(source.id, [asset.id])).resolves.toEqual(new Set());
      await expect(albumRepo.getAssetIds(target.id, [asset.id])).resolves.toEqual(new Set());
    });

    it('should only move the assets the user has access to', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { asset: otherAsset } = await ctx.newAsset({ ownerId: otherUser.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id }, [asset.id, otherAsset.id]);
      const { album: target } = await ctx.newAlbum({ ownerId: otherUser.id });
      await ctx.newAlbumUser({ albumId: target.id, userId: user.id, role: AlbumUserRole.Editor });
      await ctx.softDeleteAsset(otherAsset.id);

      await expect(
        sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset.id, otherAsset.id] }),
      ).resolves.toEqual([
        { id: asset.id, success: true },
        { id: otherAsset.id, success: false, error: BulkIdErrorReason.NO_PERMISSION },
      ]);

      const assetIds = [asset.id, otherAsset.id];
      await expect(albumRepo.getAssetIds(source.id, assetIds)).resolves.toEqual(new Set([otherAsset.id]));
      await expect(albumRepo.getAssetIds(target.id, assetIds)).resolves.toEqual(new Set([asset.id]));
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledTimes(2);
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: target.id,
        userIds: expect.arrayContaining([user.id, otherUser.id]),
        recipientIds: [otherUser.id],
      });
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: source.id,
        userIds: [user.id],
        recipientIds: [],
      });
    });

    it('should move an asset of another user that is shared through the source album', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset: otherAsset } = await ctx.newAsset({ ownerId: otherUser.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id }, [otherAsset.id]);
      const { album: target } = await ctx.newAlbum({ ownerId: user.id });

      await expect(
        sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [otherAsset.id] }),
      ).resolves.toEqual([{ id: otherAsset.id, success: true }]);

      await expect(albumRepo.getAssetIds(source.id, [otherAsset.id])).resolves.toEqual(new Set());
      await expect(albumRepo.getAssetIds(target.id, [otherAsset.id])).resolves.toEqual(new Set([otherAsset.id]));
    });

    it('should not move assets to an album the user can only view', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id }, [asset.id]);
      const { album: target } = await ctx.newAlbum({ ownerId: otherUser.id });
      await ctx.newAlbumUser({ albumId: target.id, userId: user.id, role: AlbumUserRole.Viewer });

      await expect(sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset.id] })).rejects.toThrow(
        'Not found or no albumAsset.create access',
      );

      await expect(albumRepo.getAssetIds(source.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
      await expect(albumRepo.getAssetIds(target.id, [asset.id])).resolves.toEqual(new Set());
    });

    it('should not move a locked asset that is still in the source album', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user, session: { hasElevatedPermission: true } });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { asset: lockedAsset } = await ctx.newAsset({ ownerId: user.id, visibility: AssetVisibility.Locked });
      const { asset: lockedInBoth } = await ctx.newAsset({ ownerId: user.id, visibility: AssetVisibility.Locked });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id }, [asset.id, lockedAsset.id, lockedInBoth.id]);
      const { album: target } = await ctx.newAlbum({ ownerId: user.id }, [lockedInBoth.id]);
      const assetIds = [asset.id, lockedAsset.id, lockedInBoth.id];

      await expect(sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds })).resolves.toEqual([
        { id: asset.id, success: true },
        { id: lockedAsset.id, success: false, error: BulkIdErrorReason.NO_PERMISSION },
        { id: lockedInBoth.id, success: false, error: BulkIdErrorReason.NO_PERMISSION },
      ]);

      await expect(albumRepo.getAssetIds(source.id, assetIds)).resolves.toEqual(
        new Set([lockedAsset.id, lockedInBoth.id]),
      );
      await expect(albumRepo.getAssetIds(target.id, assetIds)).resolves.toEqual(new Set([asset.id, lockedInBoth.id]));
    });

    it('should leave both albums untouched when removing from the source album fails', async () => {
      const { sut, ctx } = setup(await getKyselyDB());
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album: source } = await ctx.newAlbum({ ownerId: user.id }, [asset.id]);
      const { album: target } = await ctx.newAlbum({ ownerId: user.id });

      await sql`
        create function album_asset_delete_failure () returns trigger language plpgsql as $$
        begin
          raise exception 'album_asset delete failure';
        end
        $$
      `.execute(ctx.database);
      await sql`
        create trigger album_asset_delete_failure before delete on album_asset for each statement
        execute function album_asset_delete_failure ()
      `.execute(ctx.database);

      await expect(sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset.id] })).rejects.toThrow(
        'album_asset delete failure',
      );

      await expect(albumRepo.getAssetIds(source.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
      await expect(albumRepo.getAssetIds(target.id, [asset.id])).resolves.toEqual(new Set());
    });
  });

  describe('moveTimelineAssets', () => {
    it('should add the assets to the album and archive them', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset: asset1 } = await ctx.newAsset({ ownerId: user.id });
      const { asset: asset2 } = await ctx.newAsset({ ownerId: user.id });
      const { asset: asset3 } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id });
      const assetIds = [asset1.id, asset2.id, asset3.id];

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset1.id, asset2.id] })).resolves.toEqual([
        { id: asset1.id, success: true },
        { id: asset2.id, success: true },
      ]);

      await expect(albumRepo.getAssetIds(album.id, assetIds)).resolves.toEqual(new Set([asset1.id, asset2.id]));
      await expect(getVisibility(ctx, assetIds)).resolves.toEqual({
        [asset1.id]: AssetVisibility.Archive,
        [asset2.id]: AssetVisibility.Archive,
        [asset3.id]: AssetVisibility.Timeline,
      });
      await expect(albumRepo.getById(album.id)).resolves.toMatchObject({ albumThumbnailAssetId: asset1.id });
      expect(ctx.getMock(EventRepository).emit).toHaveBeenCalledExactlyOnceWith('AlbumUpdate', {
        id: album.id,
        userIds: [user.id],
        recipientIds: [],
      });
      expect(ctx.getMock(WebsocketRepository).clientSend).toHaveBeenCalledWith(
        'on_asset_update',
        user.id,
        expect.objectContaining({ id: asset1.id, visibility: AssetVisibility.Archive }),
      );
    });

    it('should refuse a partner asset and leave it untouched', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const { user: partner } = await ctx.newUser();
      await ctx.newPartner({ sharedById: partner.id, sharedWithId: user.id });
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { asset: partnerAsset } = await ctx.newAsset({ ownerId: partner.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id });
      const assetIds = [partnerAsset.id, asset.id];

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds })).resolves.toEqual([
        { id: partnerAsset.id, success: false, error: BulkIdErrorReason.NO_PERMISSION },
        { id: asset.id, success: true },
      ]);

      await expect(albumRepo.getAssetIds(album.id, assetIds)).resolves.toEqual(new Set([asset.id]));
      await expect(getVisibility(ctx, assetIds)).resolves.toEqual({
        [partnerAsset.id]: AssetVisibility.Timeline,
        [asset.id]: AssetVisibility.Archive,
      });
    });

    it('should archive an asset that is already in the album', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id }, [asset.id]);

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset.id] })).resolves.toEqual([
        { id: asset.id, success: true },
      ]);

      await expect(albumRepo.getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
      await expect(getVisibility(ctx, [asset.id])).resolves.toEqual({ [asset.id]: AssetVisibility.Archive });
      expect(ctx.getMock(EventRepository).emit).not.toHaveBeenCalled();
    });

    it('should add an asset that is already archived', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id, visibility: AssetVisibility.Archive });
      const { album } = await ctx.newAlbum({ ownerId: user.id });

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset.id] })).resolves.toEqual([
        { id: asset.id, success: true },
      ]);

      await expect(albumRepo.getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set([asset.id]));
      await expect(getVisibility(ctx, [asset.id])).resolves.toEqual({ [asset.id]: AssetVisibility.Archive });
    });

    it('should refuse locked, hidden and trashed assets and leave them untouched', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user, session: { hasElevatedPermission: true } });
      const { asset: lockedAsset } = await ctx.newAsset({ ownerId: user.id, visibility: AssetVisibility.Locked });
      const { asset: hiddenAsset } = await ctx.newAsset({ ownerId: user.id, visibility: AssetVisibility.Hidden });
      const { asset: trashedAsset } = await ctx.newAsset({ ownerId: user.id });
      await ctx.softDeleteAsset(trashedAsset.id);
      const { album } = await ctx.newAlbum({ ownerId: user.id });
      const assetIds = [lockedAsset.id, hiddenAsset.id, trashedAsset.id];

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds })).resolves.toEqual([
        { id: lockedAsset.id, success: false, error: BulkIdErrorReason.NO_PERMISSION },
        { id: hiddenAsset.id, success: false, error: BulkIdErrorReason.NO_PERMISSION },
        { id: trashedAsset.id, success: false, error: BulkIdErrorReason.NOT_FOUND },
      ]);

      await expect(albumRepo.getAssetIds(album.id, assetIds)).resolves.toEqual(new Set());
      await expect(getVisibility(ctx, assetIds)).resolves.toEqual({
        [lockedAsset.id]: AssetVisibility.Locked,
        [hiddenAsset.id]: AssetVisibility.Hidden,
        [trashedAsset.id]: AssetVisibility.Timeline,
      });
    });

    it('should not add assets to an album the user can only view', async () => {
      const { sut, ctx } = setup();
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: otherUser.id });
      await ctx.newAlbumUser({ albumId: album.id, userId: user.id, role: AlbumUserRole.Viewer });

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset.id] })).rejects.toThrow(
        'Not found or no albumAsset.create access',
      );

      await expect(albumRepo.getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set());
      await expect(getVisibility(ctx, [asset.id])).resolves.toEqual({ [asset.id]: AssetVisibility.Timeline });
    });

    it('should leave the album and the assets untouched when archiving fails', async () => {
      const { sut, ctx } = setup(await getKyselyDB());
      const albumRepo = ctx.get(AlbumRepository);
      const { user } = await ctx.newUser();
      const auth = factory.auth({ user });
      const { asset } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id });

      await sql`
        create function asset_archive_failure () returns trigger language plpgsql as $$
        begin
          raise exception 'asset archive failure';
        end
        $$
      `.execute(ctx.database);
      await sql`
        create trigger asset_archive_failure before update of visibility on asset for each statement
        execute function asset_archive_failure ()
      `.execute(ctx.database);

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset.id] })).rejects.toThrow(
        'asset archive failure',
      );

      await expect(albumRepo.getAssetIds(album.id, [asset.id])).resolves.toEqual(new Set());
      await expect(getVisibility(ctx, [asset.id])).resolves.toEqual({ [asset.id]: AssetVisibility.Timeline });
      await expect(albumRepo.getById(album.id)).resolves.toMatchObject({ albumThumbnailAssetId: null });
      expect(ctx.getMock(EventRepository).emit).not.toHaveBeenCalled();
    });
  });
});

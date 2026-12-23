import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { ASSET_VISIBILITY_DEPENDENT_PATHS } from 'src/constants.js';
import { BulkIdErrorReason } from 'src/dtos/asset-ids.response.dto.js';
import { AlbumUserRole, AssetVisibility, Permission } from 'src/enum.js';
import { Resource } from 'src/resource-paths.js';
import { AlbumMoveService } from 'src/services/album-move.service.js';
import { AlbumFactory } from 'test/factories/album.factory.js';
import { AssetFactory } from 'test/factories/asset.factory.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { UserFactory } from 'test/factories/user.factory.js';
import { getForAlbum } from 'test/mappers.js';
import { ServiceMocks, expectResourceEvents, newTestService } from 'test/utils.js';

describe(AlbumMoveService.name, () => {
  let sut: AlbumMoveService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AlbumMoveService));
    mocks.asset.getByIds.mockResolvedValue([]);
  });

  describe('deleteIfEmpty', () => {
    it('should delete an empty album of the owner', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.deleteIfEmpty.mockResolvedValue(true);

      await expect(sut.deleteIfEmpty(AuthFactory.create(owner), album.id)).resolves.toBeUndefined();

      expect(mocks.access.album.checkOwnerAccess).toHaveBeenCalledWith(owner.id, new Set([album.id]));
      expect(mocks.album.deleteIfEmpty).toHaveBeenCalledExactlyOnceWith(album.id);
      expect(mocks.album.delete).not.toHaveBeenCalled();
      expectResourceEvents(mocks, {
        userIds: album.albumUsers.map(({ user }) => user.id),
        changed: [Resource.albumStatistics()],
        deleted: [Resource.album(album)],
      });
    });

    it('should tell every album user and the shared link owners', async () => {
      const editor = UserFactory.create();
      const album = AlbumFactory.from().albumUser({ userId: editor.id }).build();
      const { user: owner } = album.albumUsers.find(({ role }) => role === AlbumUserRole.Owner)!;
      const albumWithLink = AlbumFactory.from({ id: album.id }).sharedLink({ userId: editor.id }).build();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum({ ...album, sharedLinks: albumWithLink.sharedLinks }));
      mocks.album.deleteIfEmpty.mockResolvedValue(true);

      await sut.deleteIfEmpty(AuthFactory.create(owner), album.id);

      expectResourceEvents(
        mocks,
        { userIds: [owner.id, editor.id], changed: [Resource.albumStatistics()], deleted: [Resource.album(album)] },
        { userIds: [editor.id], deleted: [Resource.sharedLink(albumWithLink.sharedLinks[0])] },
      );
    });

    it('should keep an album that still has assets', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.deleteIfEmpty.mockResolvedValue(false);

      await expect(sut.deleteIfEmpty(AuthFactory.create(owner), album.id)).rejects.toBeInstanceOf(ConflictException);

      expect(mocks.album.deleteIfEmpty).toHaveBeenCalledExactlyOnceWith(album.id);
      expect(mocks.resource.send).not.toHaveBeenCalled();
    });

    it('should not let a shared user delete the album', async () => {
      const editor = UserFactory.create();
      const album = AlbumFactory.from().albumUser({ userId: editor.id, role: AlbumUserRole.Editor }).build();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set());
      mocks.album.getById.mockResolvedValue(getForAlbum(album));

      await expect(sut.deleteIfEmpty(AuthFactory.create(editor), album.id)).rejects.toBeInstanceOf(BadRequestException);

      expect(mocks.album.getById).not.toHaveBeenCalled();
      expect(mocks.album.deleteIfEmpty).not.toHaveBeenCalled();
      expect(mocks.resource.send).not.toHaveBeenCalled();
    });

    it('should not delete an album of another user', async () => {
      const album = AlbumFactory.create();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set());

      await expect(sut.deleteIfEmpty(AuthFactory.create(), album.id)).rejects.toBeInstanceOf(BadRequestException);

      expect(mocks.album.deleteIfEmpty).not.toHaveBeenCalled();
      expect(mocks.resource.send).not.toHaveBeenCalled();
    });
  });

  describe('moveAssets', () => {
    it('should allow the owner to move assets', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const [asset1, asset2] = [AssetFactory.create(), AssetFactory.create()];
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id, asset2.id]));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set([asset1.id, asset2.id])).mockResolvedValueOnce(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, {
          targetAlbumId: target.id,
          assetIds: [asset1.id, asset2.id],
        }),
      ).resolves.toEqual([
        { success: true, id: asset1.id },
        { success: true, id: asset2.id },
      ]);

      expect(mocks.album.moveAssetIds).toHaveBeenCalledWith(source.id, target.id, [asset1.id, asset2.id]);
      expect(mocks.album.addAssetIds).not.toHaveBeenCalled();
      expect(mocks.album.removeAssetIds).not.toHaveBeenCalled();
      expect(mocks.album.update).toHaveBeenCalledExactlyOnceWith(
        target.id,
        {
          id: target.id,
          updatedAt: expect.any(Date),
          albumThumbnailAssetId: asset1.id,
        },
        owner.id,
      );
      expect(mocks.album.updateThumbnails).not.toHaveBeenCalled();
    });

    it('should reset the source thumbnail and keep the target thumbnail', async () => {
      const owner = UserFactory.create();
      const [asset1, asset2] = [AssetFactory.create(), AssetFactory.create()];
      const source = AlbumFactory.from({ albumThumbnailAssetId: asset1.id }).owner(owner).build();
      const target = AlbumFactory.from({ albumThumbnailAssetId: asset2.id }).owner(owner).build();
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id]));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set([asset1.id])).mockResolvedValueOnce(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, { targetAlbumId: target.id, assetIds: [asset1.id] }),
      ).resolves.toEqual([{ success: true, id: asset1.id }]);

      expect(mocks.album.update).toHaveBeenCalledWith(
        target.id,
        {
          id: target.id,
          updatedAt: expect.any(Date),
          albumThumbnailAssetId: asset2.id,
        },
        owner.id,
      );
      expect(mocks.album.updateThumbnails).toHaveBeenCalledTimes(1);
    });

    it('should notify the other users of the target album and refresh the source album', async () => {
      const user = UserFactory.create();
      const source = AlbumFactory.from().albumUser({ userId: user.id, role: AlbumUserRole.Editor }).build();
      const target = AlbumFactory.from().albumUser({ userId: user.id, role: AlbumUserRole.Editor }).build();
      const { user: targetOwner } = target.albumUsers.find(({ role }) => role === AlbumUserRole.Owner)!;
      const [asset1, asset2] = [AssetFactory.create(), AssetFactory.create()];
      mocks.access.album.checkSharedAlbumAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id, asset2.id]));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set([asset1.id, asset2.id])).mockResolvedValueOnce(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(user), source.id, {
          targetAlbumId: target.id,
          assetIds: [asset1.id, asset2.id],
        }),
      ).resolves.toEqual([
        { success: true, id: asset1.id },
        { success: true, id: asset2.id },
      ]);

      expect(mocks.album.moveAssetIds).toHaveBeenCalledWith(source.id, target.id, [asset1.id, asset2.id]);
      expect(mocks.event.emit).toHaveBeenCalledTimes(2);
      expect(mocks.event.emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: target.id,
        userIds: target.albumUsers.map(({ user }) => user.id),
        recipientIds: [targetOwner.id],
      });
      expect(mocks.event.emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: source.id,
        userIds: source.albumUsers.map(({ user }) => user.id),
        recipientIds: [],
      });
      expectResourceEvents(
        mocks,
        { userIds: target.albumUsers.map(({ user }) => user.id), changed: [Resource.album(target)] },
        { userIds: source.albumUsers.map(({ user }) => user.id), changed: [Resource.album(source)] },
      );
    });

    it('should move assets that are already in the target album', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().albumUser({ userId: owner.id, role: AlbumUserRole.Editor }).build();
      const asset = AssetFactory.create();
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) =>
        Promise.resolve(new Set([...albumIds].filter((albumId) => albumId === source.id))),
      );
      mocks.access.album.checkSharedAlbumAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      const albumAssetIds: Record<string, string[]> = { [source.id]: [asset.id], [target.id]: [asset.id] };
      mocks.album.getAssetIds.mockImplementation((albumId, assetIds) =>
        Promise.resolve(new Set(assetIds.filter((assetId) => albumAssetIds[albumId]?.includes(assetId)))),
      );

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).resolves.toEqual([{ success: true, id: asset.id }]);

      expect(mocks.album.moveAssetIds).toHaveBeenCalledWith(source.id, target.id, [asset.id]);
      expect(mocks.album.update).not.toHaveBeenCalled();
      expect(mocks.event.emit).toHaveBeenCalledExactlyOnceWith('AlbumUpdate', {
        id: source.id,
        userIds: source.albumUsers.map(({ user }) => user.id),
        recipientIds: [],
      });
      expectResourceEvents(mocks, {
        userIds: source.albumUsers.map(({ user }) => user.id),
        changed: [Resource.album(source)],
      });
    });

    it('should skip assets not in the source album', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const [asset1, asset2] = [AssetFactory.create(), AssetFactory.create()];
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id]));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set([asset1.id])).mockResolvedValueOnce(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, {
          targetAlbumId: target.id,
          assetIds: [asset1.id, asset2.id, asset1.id],
        }),
      ).resolves.toEqual([
        { success: true, id: asset1.id },
        { success: false, id: asset2.id, error: BulkIdErrorReason.NOT_FOUND },
        { success: false, id: asset1.id, error: BulkIdErrorReason.NOT_FOUND },
      ]);

      expect(mocks.album.moveAssetIds).toHaveBeenCalledWith(source.id, target.id, [asset1.id]);
    });

    it('should not write anything when no asset can be moved', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create();
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValue(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).resolves.toEqual([{ success: false, id: asset.id, error: BulkIdErrorReason.NOT_FOUND }]);

      expect(mocks.album.moveAssetIds).not.toHaveBeenCalled();
      expect(mocks.album.update).not.toHaveBeenCalled();
      expect(mocks.album.updateThumbnails).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
      expect(mocks.resource.send).not.toHaveBeenCalled();
    });

    it('should skip assets the user is not allowed to add to the target album', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const [asset1, asset2] = [AssetFactory.create(), AssetFactory.create()];
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id]));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set([asset1.id, asset2.id])).mockResolvedValueOnce(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, {
          targetAlbumId: target.id,
          assetIds: [asset1.id, asset2.id],
        }),
      ).resolves.toEqual([
        { success: true, id: asset1.id },
        { success: false, id: asset2.id, error: BulkIdErrorReason.NO_PERMISSION },
      ]);

      expect(mocks.access.asset.checkPartnerAccess).toHaveBeenCalledWith(owner.id, new Set([asset2.id]));
      expect(mocks.album.moveAssetIds).toHaveBeenCalledWith(source.id, target.id, [asset1.id]);
    });

    it('should let an editor move an asset of another user that is already in the target album', async () => {
      const user = UserFactory.create();
      const source = AlbumFactory.from().albumUser({ userId: user.id, role: AlbumUserRole.Editor }).build();
      const target = AlbumFactory.from().owner(user).build();
      const asset = AssetFactory.create();
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) =>
        Promise.resolve(new Set([...albumIds].filter((albumId) => albumId === target.id))),
      );
      mocks.access.album.checkSharedAlbumAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set([asset.id])).mockResolvedValueOnce(new Set([asset.id]));

      await expect(
        sut.moveAssets(AuthFactory.create(user), source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).resolves.toEqual([{ success: true, id: asset.id }]);

      expect(mocks.album.moveAssetIds).toHaveBeenCalledExactlyOnceWith(source.id, target.id, [asset.id]);
    });

    it('should skip locked assets, like adding them to an album does', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const lockedAsset = AssetFactory.create({ visibility: AssetVisibility.Locked });
      const [timelineAsset, hiddenAsset] = [
        AssetFactory.create({ visibility: AssetVisibility.Timeline }),
        AssetFactory.create({ visibility: AssetVisibility.Hidden }),
      ];
      const assetIds = [lockedAsset.id, timelineAsset.id, hiddenAsset.id];
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.access.asset.checkAlbumAccess.mockResolvedValue(new Set(assetIds));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValueOnce(new Set(assetIds)).mockResolvedValueOnce(new Set());
      mocks.asset.getByIds.mockResolvedValue([lockedAsset, timelineAsset, hiddenAsset]);

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, { targetAlbumId: target.id, assetIds }),
      ).resolves.toEqual([
        { success: false, id: lockedAsset.id, error: BulkIdErrorReason.NO_PERMISSION },
        { success: true, id: timelineAsset.id },
        { success: true, id: hiddenAsset.id },
      ]);

      expect(mocks.asset.getByIds).toHaveBeenCalledExactlyOnceWith(assetIds);
      expect(mocks.album.moveAssetIds).toHaveBeenCalledWith(source.id, target.id, [timelineAsset.id, hiddenAsset.id]);
    });

    it('should not take a locked asset out of the source album when it is already in the target album', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create({ visibility: AssetVisibility.Locked });
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));
      mocks.album.getById.mockResolvedValueOnce(getForAlbum(source)).mockResolvedValueOnce(getForAlbum(target));
      mocks.album.getAssetIds.mockResolvedValue(new Set([asset.id]));
      mocks.asset.getByIds.mockResolvedValue([asset]);

      await expect(
        sut.moveAssets(AuthFactory.create(owner), source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).resolves.toEqual([{ success: false, id: asset.id, error: BulkIdErrorReason.NO_PERMISSION }]);

      expect(mocks.album.moveAssetIds).not.toHaveBeenCalled();
    });

    it('should not allow moving assets to the same album', async () => {
      const album = AlbumFactory.create();
      const { user: owner } = album.albumUsers.find(({ role }) => role === AlbumUserRole.Owner)!;
      const asset = AssetFactory.create();
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) => Promise.resolve(albumIds));

      await expect(
        sut.moveAssets(AuthFactory.create(owner), album.id, { targetAlbumId: album.id, assetIds: [asset.id] }),
      ).rejects.toThrow(new BadRequestException('Cannot move assets to the same album'));

      expect(mocks.album.getAssetIds).not.toHaveBeenCalled();
      expect(mocks.album.moveAssetIds).not.toHaveBeenCalled();
    });

    it('should not allow a shared user with viewer access to the target album to move assets', async () => {
      const user = UserFactory.create();
      const source = AlbumFactory.from().owner(user).build();
      const target = AlbumFactory.from().albumUser({ userId: user.id, role: AlbumUserRole.Viewer }).build();
      const asset = AssetFactory.create();
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) =>
        Promise.resolve(new Set([...albumIds].filter((albumId) => albumId === source.id))),
      );
      mocks.access.album.checkSharedAlbumAccess.mockResolvedValue(new Set());

      await expect(
        sut.moveAssets(AuthFactory.create(user), source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).rejects.toThrow(new BadRequestException('Not found or no albumAsset.create access'));

      expect(mocks.access.album.checkSharedAlbumAccess).toHaveBeenCalledWith(
        user.id,
        new Set([target.id]),
        AlbumUserRole.Editor,
      );
      expect(mocks.album.moveAssetIds).not.toHaveBeenCalled();
    });

    it('should not allow unauthorized access to the source album', async () => {
      const user = UserFactory.create();
      const source = AlbumFactory.create();
      const target = AlbumFactory.from().owner(user).build();
      const asset = AssetFactory.create({ ownerId: user.id });
      mocks.access.album.checkOwnerAccess.mockImplementation((_, albumIds) =>
        Promise.resolve(new Set([...albumIds].filter((albumId) => albumId === target.id))),
      );

      await expect(
        sut.moveAssets(AuthFactory.create(user), source.id, { targetAlbumId: target.id, assetIds: [asset.id] }),
      ).rejects.toThrow(new BadRequestException('Not found or no albumAsset.delete access'));

      expect(mocks.album.moveAssetIds).not.toHaveBeenCalled();
    });

    it('should require the albumAsset.create permission for an api key', async () => {
      const owner = UserFactory.create();
      const source = AlbumFactory.from().owner(owner).build();
      const target = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create();
      const auth = AuthFactory.from(owner)
        .apiKey({ permissions: [Permission.AlbumAssetDelete] })
        .build();

      await expect(sut.moveAssets(auth, source.id, { targetAlbumId: target.id, assetIds: [asset.id] })).rejects.toThrow(
        new ForbiddenException('Missing required permission: albumAsset.create'),
      );

      expect(mocks.access.album.checkOwnerAccess).not.toHaveBeenCalled();
      expect(mocks.album.moveAssetIds).not.toHaveBeenCalled();
    });
  });

  describe('moveTimelineAssets', () => {
    it('should add the assets to the album and archive them', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const [asset1, asset2] = [AssetFactory.create({ ownerId: owner.id }), AssetFactory.create({ ownerId: owner.id })];
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id, asset2.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set());
      mocks.asset.getByIds.mockResolvedValue([asset1, asset2]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds: [asset1.id, asset2.id] }),
      ).resolves.toEqual([
        { success: true, id: asset1.id },
        { success: true, id: asset2.id },
      ]);

      expect(mocks.album.getAssetIds).toHaveBeenCalledExactlyOnceWith(album.id, [asset1.id, asset2.id]);
      expect(mocks.album.addAssetIdsAndArchive).toHaveBeenCalledExactlyOnceWith(album.id, [asset1.id, asset2.id]);
      expect(mocks.album.addAssetIds).not.toHaveBeenCalled();
      expect(mocks.asset.updateAll).not.toHaveBeenCalled();
      expect(mocks.album.update).toHaveBeenCalledExactlyOnceWith(
        album.id,
        { id: album.id, updatedAt: expect.any(Date), albumThumbnailAssetId: asset1.id },
        owner.id,
      );
      const userIds = album.albumUsers.map(({ user }) => user.id);
      expect(mocks.event.emit).toHaveBeenCalledExactlyOnceWith('AlbumUpdate', {
        id: album.id,
        userIds,
        recipientIds: userIds.filter((userId) => userId !== owner.id),
      });
      expectResourceEvents(
        mocks,
        { userIds, changed: [Resource.album(album)] },
        { userIds: [owner.id], changed: [Resource.assets(), ...ASSET_VISIBILITY_DEPENDENT_PATHS] },
      );
      expect(mocks.asset.getByIds).toHaveBeenLastCalledWith([asset1.id, asset2.id]);
      expect(mocks.websocket.clientSend).toHaveBeenCalledTimes(2);
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_asset_update',
        owner.id,
        expect.objectContaining({ id: asset1.id }),
      );
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_asset_update',
        owner.id,
        expect.objectContaining({ id: asset2.id }),
      );
    });

    it('should notify the other users of a shared album and keep its thumbnail', async () => {
      const user = UserFactory.create();
      const [asset1, asset2] = [AssetFactory.create({ ownerId: user.id }), AssetFactory.create({ ownerId: user.id })];
      const album = AlbumFactory.from({ albumThumbnailAssetId: asset2.id })
        .albumUser({ userId: user.id, role: AlbumUserRole.Editor })
        .build();
      const { user: albumOwner } = album.albumUsers.find(({ role }) => role === AlbumUserRole.Owner)!;
      mocks.access.album.checkSharedAlbumAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset1.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set());
      mocks.asset.getByIds.mockResolvedValue([asset1]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(user), album.id, { assetIds: [asset1.id] }),
      ).resolves.toEqual([{ success: true, id: asset1.id }]);

      const userIds = album.albumUsers.map(({ user }) => user.id);
      expect(mocks.access.album.checkSharedAlbumAccess).toHaveBeenCalledWith(
        user.id,
        new Set([album.id]),
        AlbumUserRole.Editor,
      );
      expect(mocks.album.update).toHaveBeenCalledExactlyOnceWith(
        album.id,
        { id: album.id, updatedAt: expect.any(Date), albumThumbnailAssetId: asset2.id },
        user.id,
      );
      expect(mocks.event.emit).toHaveBeenCalledExactlyOnceWith('AlbumUpdate', {
        id: album.id,
        userIds,
        recipientIds: [albumOwner.id],
      });
      expectResourceEvents(
        mocks,
        { userIds, changed: [Resource.album(album)] },
        { userIds: [user.id], changed: [Resource.assets(), ...ASSET_VISIBILITY_DEPENDENT_PATHS] },
      );
    });

    it('should archive assets that are already in the album without updating the album', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create({ ownerId: owner.id });
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set([asset.id]));
      mocks.asset.getByIds.mockResolvedValue([asset]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds: [asset.id] }),
      ).resolves.toEqual([{ success: true, id: asset.id }]);

      expect(mocks.album.addAssetIdsAndArchive).toHaveBeenCalledExactlyOnceWith(album.id, [asset.id]);
      expect(mocks.album.update).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
      expectResourceEvents(mocks, {
        userIds: [owner.id],
        changed: [Resource.assets(), ...ASSET_VISIBILITY_DEPENDENT_PATHS],
      });
      expect(mocks.websocket.clientSend).toHaveBeenCalledExactlyOnceWith(
        'on_asset_update',
        owner.id,
        expect.objectContaining({ id: asset.id }),
      );
    });

    it('should add assets that are already archived', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create({ ownerId: owner.id, visibility: AssetVisibility.Archive });
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set());
      mocks.asset.getByIds.mockResolvedValue([asset]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds: [asset.id] }),
      ).resolves.toEqual([{ success: true, id: asset.id }]);

      expect(mocks.album.addAssetIdsAndArchive).toHaveBeenCalledExactlyOnceWith(album.id, [asset.id]);
    });

    it('should refuse assets of a partner', async () => {
      const owner = UserFactory.create();
      const partner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const ownAsset = AssetFactory.create({ ownerId: owner.id });
      const partnerAsset = AssetFactory.create({ ownerId: partner.id });
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([ownAsset.id]));
      mocks.access.asset.checkPartnerAccess.mockResolvedValue(new Set([partnerAsset.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set());
      mocks.asset.getByIds.mockImplementation((ids) =>
        Promise.resolve([ownAsset, partnerAsset].filter(({ id }) => ids.includes(id))),
      );

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds: [partnerAsset.id, ownAsset.id] }),
      ).resolves.toEqual([
        { success: false, id: partnerAsset.id, error: BulkIdErrorReason.NO_PERMISSION },
        { success: true, id: ownAsset.id },
      ]);

      expect(mocks.album.addAssetIdsAndArchive).toHaveBeenCalledExactlyOnceWith(album.id, [ownAsset.id]);
      expect(mocks.websocket.clientSend).toHaveBeenCalledExactlyOnceWith(
        'on_asset_update',
        owner.id,
        expect.objectContaining({ id: ownAsset.id }),
      );
    });

    it('should refuse assets of another user that are shared through an album', async () => {
      const user = UserFactory.create();
      const album = AlbumFactory.from().owner(user).build();
      const otherAsset = AssetFactory.create();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkAlbumAccess.mockResolvedValue(new Set([otherAsset.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.asset.getByIds.mockResolvedValue([otherAsset]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(user), album.id, { assetIds: [otherAsset.id] }),
      ).resolves.toEqual([{ success: false, id: otherAsset.id, error: BulkIdErrorReason.NO_PERMISSION }]);

      expect(mocks.album.addAssetIdsAndArchive).not.toHaveBeenCalled();
    });

    it('should refuse locked, hidden and trashed assets', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const lockedAsset = AssetFactory.create({ ownerId: owner.id, visibility: AssetVisibility.Locked });
      const hiddenAsset = AssetFactory.create({ ownerId: owner.id, visibility: AssetVisibility.Hidden });
      const trashedAsset = AssetFactory.create({ ownerId: owner.id, deletedAt: new Date() });
      const assetIds = [lockedAsset.id, hiddenAsset.id, trashedAsset.id];
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set(assetIds));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.asset.getByIds.mockResolvedValue([lockedAsset, hiddenAsset, trashedAsset]);

      await expect(sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds })).resolves.toEqual([
        { success: false, id: lockedAsset.id, error: BulkIdErrorReason.NO_PERMISSION },
        { success: false, id: hiddenAsset.id, error: BulkIdErrorReason.NO_PERMISSION },
        { success: false, id: trashedAsset.id, error: BulkIdErrorReason.NOT_FOUND },
      ]);

      expect(mocks.album.addAssetIdsAndArchive).not.toHaveBeenCalled();
    });

    it('should refuse a locked asset of the owner even with an elevated session', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const lockedAsset = AssetFactory.create({ ownerId: owner.id, visibility: AssetVisibility.Locked });
      const auth = AuthFactory.from(owner).session({ hasElevatedPermission: true }).build();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockImplementation((_userId, ids, hasElevatedPermission) =>
        Promise.resolve(hasElevatedPermission ? ids : new Set()),
      );
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.asset.getByIds.mockResolvedValue([lockedAsset]);

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [lockedAsset.id] })).resolves.toEqual([
        { success: false, id: lockedAsset.id, error: BulkIdErrorReason.NO_PERMISSION },
      ]);

      expect(mocks.access.asset.checkOwnerAccess).toHaveBeenCalledWith(owner.id, new Set([lockedAsset.id]), false);
      expect(mocks.access.asset.checkOwnerAccess).toHaveBeenCalledWith(owner.id, new Set([lockedAsset.id]), true);
      expect(mocks.album.addAssetIdsAndArchive).not.toHaveBeenCalled();
    });

    it('should report unknown assets and assets the user cannot see as not found', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const foreignAsset = AssetFactory.create();
      const unknownAssetId = AssetFactory.create().id;
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.asset.getByIds.mockResolvedValue([foreignAsset]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds: [foreignAsset.id, unknownAssetId] }),
      ).resolves.toEqual([
        { success: false, id: foreignAsset.id, error: BulkIdErrorReason.NOT_FOUND },
        { success: false, id: unknownAssetId, error: BulkIdErrorReason.NOT_FOUND },
      ]);

      expect(mocks.album.getAssetIds).not.toHaveBeenCalled();
      expect(mocks.album.addAssetIdsAndArchive).not.toHaveBeenCalled();
      expect(mocks.album.update).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
      expect(mocks.resource.send).not.toHaveBeenCalled();
      expect(mocks.websocket.clientSend).not.toHaveBeenCalled();
    });

    it('should report a repeated asset id as a duplicate', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create({ ownerId: owner.id });
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set());
      mocks.asset.getByIds.mockResolvedValue([asset]);

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(owner), album.id, { assetIds: [asset.id, asset.id] }),
      ).resolves.toEqual([
        { success: true, id: asset.id },
        { success: false, id: asset.id, error: BulkIdErrorReason.DUPLICATE },
      ]);

      expect(mocks.album.addAssetIdsAndArchive).toHaveBeenCalledExactlyOnceWith(album.id, [asset.id]);
    });

    it('should not allow a shared user with viewer access to add assets', async () => {
      const user = UserFactory.create();
      const album = AlbumFactory.from().albumUser({ userId: user.id, role: AlbumUserRole.Viewer }).build();
      const asset = AssetFactory.create({ ownerId: user.id });

      await expect(
        sut.moveTimelineAssets(AuthFactory.create(user), album.id, { assetIds: [asset.id] }),
      ).rejects.toThrow(new BadRequestException('Not found or no albumAsset.create access'));

      expect(mocks.access.album.checkSharedAlbumAccess).toHaveBeenCalledWith(
        user.id,
        new Set([album.id]),
        AlbumUserRole.Editor,
      );
      expect(mocks.album.addAssetIdsAndArchive).not.toHaveBeenCalled();
    });

    it('should require the asset.update permission for an api key', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create({ ownerId: owner.id });
      const auth = AuthFactory.from(owner)
        .apiKey({ permissions: [Permission.AlbumAssetCreate] })
        .build();

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset.id] })).rejects.toThrow(
        new ForbiddenException('Missing required permission: asset.update'),
      );

      expect(mocks.access.album.checkOwnerAccess).not.toHaveBeenCalled();
      expect(mocks.album.addAssetIdsAndArchive).not.toHaveBeenCalled();
    });

    it('should allow an api key with both permissions', async () => {
      const owner = UserFactory.create();
      const album = AlbumFactory.from().owner(owner).build();
      const asset = AssetFactory.create({ ownerId: owner.id });
      const auth = AuthFactory.from(owner)
        .apiKey({ permissions: [Permission.AlbumAssetCreate, Permission.AssetUpdate] })
        .build();
      mocks.access.album.checkOwnerAccess.mockResolvedValue(new Set([album.id]));
      mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
      mocks.album.getById.mockResolvedValue(getForAlbum(album));
      mocks.album.getAssetIds.mockResolvedValue(new Set());
      mocks.asset.getByIds.mockResolvedValue([asset]);

      await expect(sut.moveTimelineAssets(auth, album.id, { assetIds: [asset.id] })).resolves.toEqual([
        { success: true, id: asset.id },
      ]);

      expect(mocks.album.addAssetIdsAndArchive).toHaveBeenCalledExactlyOnceWith(album.id, [asset.id]);
    });
  });
});

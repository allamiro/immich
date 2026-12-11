import { BadRequestException } from '@nestjs/common';
import { AlbumUserRole, AssetVisibility } from 'src/enum.js';
import { Resource } from 'src/resource-paths.js';
import { AssetService } from 'src/services/asset.service.js';
import { AlbumFactory } from 'test/factories/album.factory.js';
import { AssetFactory } from 'test/factories/asset.factory.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { UserFactory } from 'test/factories/user.factory.js';
import { getForAlbum, getForAsset } from 'test/mappers.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

const setup = (mocks: ServiceMocks) => {
  const auth = AuthFactory.create();
  const asset = AssetFactory.from().owner(auth.user).build();
  mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
  mocks.asset.getById.mockResolvedValue(getForAsset(asset));
  mocks.asset.update.mockResolvedValue(getForAsset(asset));
  mocks.album.getByAssetId.mockResolvedValue([]);
  return { auth, asset };
};

describe(AssetService.name, () => {
  let sut: AssetService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AssetService));
  });

  describe('update locked visibility', () => {
    it('removes the asset from every album when it is locked', async () => {
      const { auth, asset } = setup(mocks);

      await sut.update(auth, asset.id, { visibility: AssetVisibility.Locked });

      expect(mocks.album.getByAssetId).toHaveBeenCalledExactlyOnceWith(auth.user.id, asset.id);
      expect(mocks.album.removeAssetsFromAll).toHaveBeenCalledExactlyOnceWith([asset.id]);
      expect(mocks.album.updateThumbnails).toHaveBeenCalledTimes(1);
      expect(mocks.event.emit).not.toHaveBeenCalledWith('AlbumUpdate', expect.anything());
    });

    it('tells every member of each album that lost the asset', async () => {
      const { auth, asset } = setup(mocks);
      const member = UserFactory.create();
      const sharedAlbum = AlbumFactory.from()
        .owner(auth.user)
        .albumUser({ userId: member.id, role: AlbumUserRole.Viewer }, (builder) => builder.user(member))
        .build();
      const ownAlbum = AlbumFactory.from().owner(auth.user).build();
      mocks.album.getByAssetId.mockResolvedValue([getForAlbum(sharedAlbum), getForAlbum(ownAlbum)] as never);

      await sut.update(auth, asset.id, { visibility: AssetVisibility.Locked });

      const sharedUserIds = sharedAlbum.albumUsers.map(({ user }) => user.id);
      const ownUserIds = ownAlbum.albumUsers.map(({ user }) => user.id);
      expect(sharedUserIds).toContain(member.id);
      expect(mocks.resource.send).toHaveBeenCalledWith({
        userIds: sharedUserIds,
        changed: [Resource.album({ id: sharedAlbum.id })],
      });
      expect(mocks.resource.send).toHaveBeenCalledWith({
        userIds: ownUserIds,
        changed: [Resource.album({ id: ownAlbum.id })],
      });
      expect(mocks.event.emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: sharedAlbum.id,
        userIds: sharedUserIds,
        recipientIds: [],
      });
      expect(mocks.event.emit).toHaveBeenCalledWith('AlbumUpdate', {
        id: ownAlbum.id,
        userIds: ownUserIds,
        recipientIds: [],
      });
      expect(mocks.album.removeAssetsFromAll.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.resource.send.mock.invocationCallOrder[0],
      );
    });

    it.each([AssetVisibility.Archive, AssetVisibility.Timeline, AssetVisibility.Hidden])(
      'keeps the asset in its albums when the visibility becomes %s',
      async (visibility) => {
        const { auth, asset } = setup(mocks);

        await sut.update(auth, asset.id, { visibility });

        expect(mocks.album.removeAssetsFromAll).not.toHaveBeenCalled();
        expect(mocks.album.updateThumbnails).not.toHaveBeenCalled();
      },
    );

    it('keeps the asset in its albums when the visibility does not change', async () => {
      const { auth, asset } = setup(mocks);

      await sut.update(auth, asset.id, { isFavorite: true });

      expect(mocks.album.removeAssetsFromAll).not.toHaveBeenCalled();
    });

    it('does not touch albums when the asset cannot be updated', async () => {
      const { auth, asset } = setup(mocks);
      mocks.asset.update.mockResolvedValue(undefined as never);

      await expect(sut.update(auth, asset.id, { visibility: AssetVisibility.Locked })).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(mocks.album.removeAssetsFromAll).not.toHaveBeenCalled();
    });
  });
});

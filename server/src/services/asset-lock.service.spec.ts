import { BadRequestException } from '@nestjs/common';
import { AssetVisibility } from 'src/enum.js';
import { AssetService } from 'src/services/asset.service.js';
import { AssetFactory } from 'test/factories/asset.factory.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { getForAsset } from 'test/mappers.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

const setup = (mocks: ServiceMocks) => {
  const auth = AuthFactory.create();
  const asset = AssetFactory.from().owner(auth.user).build();
  mocks.access.asset.checkOwnerAccess.mockResolvedValue(new Set([asset.id]));
  mocks.asset.getById.mockResolvedValue(getForAsset(asset));
  mocks.asset.update.mockResolvedValue(getForAsset(asset));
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

      expect(mocks.album.removeAssetsFromAll).toHaveBeenCalledExactlyOnceWith([asset.id]);
    });

    it.each([AssetVisibility.Archive, AssetVisibility.Timeline, AssetVisibility.Hidden])(
      'keeps the asset in its albums when the visibility becomes %s',
      async (visibility) => {
        const { auth, asset } = setup(mocks);

        await sut.update(auth, asset.id, { visibility });

        expect(mocks.album.removeAssetsFromAll).not.toHaveBeenCalled();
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

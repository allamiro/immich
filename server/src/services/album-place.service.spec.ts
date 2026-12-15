import { AlbumPlaceService } from 'src/services/album-place.service.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { factory } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe(AlbumPlaceService.name, () => {
  let sut: AlbumPlaceService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(AlbumPlaceService));
  });

  describe('getPlaces', () => {
    it('should return the country that holds more than half of the located assets', async () => {
      const albumId = factory.uuid();
      mocks.album.getCountryCounts.mockResolvedValue([
        { albumId, country: 'France', assetCount: 2 },
        { albumId, country: 'Italy', assetCount: 3 },
      ]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([
        { albumId, country: 'Italy', countryCount: 2 },
      ]);
    });

    it('should return the only country of an album', async () => {
      const albumId = factory.uuid();
      mocks.album.getCountryCounts.mockResolvedValue([{ albumId, country: 'Japan', assetCount: 1 }]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([
        { albumId, country: 'Japan', countryCount: 1 },
      ]);
    });

    it('should return no country for an exact tie between two countries', async () => {
      const albumId = factory.uuid();
      mocks.album.getCountryCounts.mockResolvedValue([
        { albumId, country: 'France', assetCount: 4 },
        { albumId, country: 'Italy', assetCount: 4 },
      ]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([{ albumId, country: null, countryCount: 2 }]);
    });

    it('should return no country when the largest of three countries holds no majority', async () => {
      const albumId = factory.uuid();
      mocks.album.getCountryCounts.mockResolvedValue([
        { albumId, country: 'France', assetCount: 4 },
        { albumId, country: 'Italy', assetCount: 3 },
        { albumId, country: 'Spain', assetCount: 2 },
      ]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([{ albumId, country: null, countryCount: 3 }]);
    });

    it('should return the majority country among three countries', async () => {
      const albumId = factory.uuid();
      mocks.album.getCountryCounts.mockResolvedValue([
        { albumId, country: 'France', assetCount: 1 },
        { albumId, country: 'Italy', assetCount: 1 },
        { albumId, country: 'Spain', assetCount: 3 },
      ]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([
        { albumId, country: 'Spain', countryCount: 3 },
      ]);
    });

    it('should leave out albums without located assets', async () => {
      mocks.album.getCountryCounts.mockResolvedValue([]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([]);
    });

    it('should keep the countries of each album apart', async () => {
      const [firstAlbumId, secondAlbumId] = [factory.uuid(), factory.uuid()];
      mocks.album.getCountryCounts.mockResolvedValue([
        { albumId: firstAlbumId, country: 'France', assetCount: 5 },
        { albumId: secondAlbumId, country: 'Italy', assetCount: 1 },
        { albumId: secondAlbumId, country: 'Spain', assetCount: 1 },
      ]);

      await expect(sut.getPlaces(AuthFactory.create())).resolves.toEqual([
        { albumId: firstAlbumId, country: 'France', countryCount: 1 },
        { albumId: secondAlbumId, country: null, countryCount: 2 },
      ]);
    });

    it('should only ask for the albums the authenticated user can read', async () => {
      const auth = AuthFactory.create();
      mocks.album.getCountryCounts.mockResolvedValue([]);

      await sut.getPlaces(auth);

      expect(mocks.album.getCountryCounts).toHaveBeenCalledExactlyOnceWith(auth.user.id);
      expect(mocks.album.getAll).not.toHaveBeenCalled();
      expect(mocks.album.getAllIds).not.toHaveBeenCalled();
    });
  });
});

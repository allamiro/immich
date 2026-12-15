import { Kysely } from 'kysely';
import { AlbumUserRole, AssetVisibility } from 'src/enum.js';
import { AlbumUserRepository } from 'src/repositories/album-user.repository.js';
import { AlbumRepository } from 'src/repositories/album.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { DB } from 'src/schema/index.js';
import { AlbumPlaceService } from 'src/services/album-place.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const setup = () => {
  return newMediumService(AlbumPlaceService, {
    database: defaultDatabase,
    real: [AlbumRepository, AlbumUserRepository, AssetRepository, UserRepository],
    mock: [LoggingRepository],
  });
};

type Context = ReturnType<typeof setup>['ctx'];
type AssetOptions = { deletedAt?: Date; visibility?: AssetVisibility };

const newAssetsIn = async (ctx: Context, ownerId: string, countries: (string | null)[], options: AssetOptions = {}) => {
  const assetIds: string[] = [];
  for (const country of countries) {
    const { asset } = await ctx.newAsset({ ownerId, ...options });
    await ctx.newExif({ assetId: asset.id, country });
    assetIds.push(asset.id);
  }
  return assetIds;
};

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(AlbumPlaceService.name, () => {
  describe('getPlaces', () => {
    it('should return the country that holds more than half of the located assets', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, ['Italy', 'Italy', 'France']);
      const { album } = await ctx.newAlbum({ ownerId: user.id }, assetIds);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([
        { albumId: album.id, country: 'Italy', countryCount: 2 },
      ]);
    });

    it('should return no country for an exact tie', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, ['Italy', 'France']);
      const { album } = await ctx.newAlbum({ ownerId: user.id }, assetIds);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([
        { albumId: album.id, country: null, countryCount: 2 },
      ]);
    });

    it('should return no country when three countries share the album without a majority', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, ['Italy', 'Italy', 'France', 'Spain']);
      const { album } = await ctx.newAlbum({ ownerId: user.id }, assetIds);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([
        { albumId: album.id, country: null, countryCount: 3 },
      ]);
    });

    it('should ignore assets without a country when looking for the majority', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, ['Japan', null, null, '']);
      const { asset: assetWithoutExif } = await ctx.newAsset({ ownerId: user.id });
      const { album } = await ctx.newAlbum({ ownerId: user.id }, [...assetIds, assetWithoutExif.id]);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([
        { albumId: album.id, country: 'Japan', countryCount: 1 },
      ]);
    });

    it('should leave out empty albums and albums without located assets', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, [null, '']);
      await ctx.newAlbum({ ownerId: user.id }, assetIds);
      await ctx.newAlbum({ ownerId: user.id });

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([]);
    });

    it('should not count trashed assets', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const keptAssetIds = await newAssetsIn(ctx, user.id, ['France']);
      const trashedAssetIds = await newAssetsIn(ctx, user.id, ['Italy', 'Italy'], { deletedAt: new Date() });
      const { album } = await ctx.newAlbum({ ownerId: user.id }, [...keptAssetIds, ...trashedAssetIds]);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([
        { albumId: album.id, country: 'France', countryCount: 1 },
      ]);
    });

    it('should not count locked or hidden assets', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const timelineAssetIds = await newAssetsIn(ctx, user.id, ['France']);
      const archivedAssetIds = await newAssetsIn(ctx, user.id, ['France'], { visibility: AssetVisibility.Archive });
      const lockedAssetIds = await newAssetsIn(ctx, user.id, ['Italy', 'Italy'], {
        visibility: AssetVisibility.Locked,
      });
      const hiddenAssetIds = await newAssetsIn(ctx, user.id, ['Spain'], { visibility: AssetVisibility.Hidden });
      const { album } = await ctx.newAlbum({ ownerId: user.id }, [
        ...timelineAssetIds,
        ...archivedAssetIds,
        ...lockedAssetIds,
        ...hiddenAssetIds,
      ]);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([
        { albumId: album.id, country: 'France', countryCount: 1 },
      ]);
    });

    it('should not return deleted albums', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, ['France']);
      await ctx.newAlbum({ ownerId: user.id, deletedAt: new Date() }, assetIds);

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([]);
    });

    it('should return owned albums and albums shared with the user, each with its own countries', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const ownedAssetIds = await newAssetsIn(ctx, user.id, ['France']);
      const sharedAssetIds = await newAssetsIn(ctx, otherUser.id, ['Italy', 'Spain']);
      const { album: ownedAlbum } = await ctx.newAlbum({ ownerId: user.id }, ownedAssetIds);
      const { album: sharedAlbum } = await ctx.newAlbum({ ownerId: otherUser.id }, sharedAssetIds);
      await ctx.newAlbumUser({ albumId: sharedAlbum.id, userId: user.id, role: AlbumUserRole.Viewer });

      const places = await sut.getPlaces(factory.auth({ user }));

      expect(places).toHaveLength(2);
      expect(places).toEqual(
        expect.arrayContaining([
          { albumId: ownedAlbum.id, country: 'France', countryCount: 1 },
          { albumId: sharedAlbum.id, country: null, countryCount: 2 },
        ]),
      );
    });

    it('should not return albums of other users that are not shared with the user', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const { user: thirdUser } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, otherUser.id, ['Italy']);
      const { album } = await ctx.newAlbum({ ownerId: otherUser.id }, assetIds);
      await ctx.newAlbumUser({ albumId: album.id, userId: thirdUser.id, role: AlbumUserRole.Editor });

      await expect(sut.getPlaces(factory.auth({ user }))).resolves.toEqual([]);
      await expect(sut.getPlaces(factory.auth({ user: thirdUser }))).resolves.toEqual([
        { albumId: album.id, country: 'Italy', countryCount: 1 },
      ]);
    });

    it('should count an asset once for an album shared with several users', async () => {
      const { ctx } = setup();
      const { user } = await ctx.newUser();
      const { user: editor } = await ctx.newUser();
      const { user: viewer } = await ctx.newUser();
      const assetIds = await newAssetsIn(ctx, user.id, ['France', 'Italy', 'Italy']);
      const { album } = await ctx.newAlbum({ ownerId: user.id }, assetIds);
      await ctx.newAlbumUser({ albumId: album.id, userId: editor.id, role: AlbumUserRole.Editor });
      await ctx.newAlbumUser({ albumId: album.id, userId: viewer.id, role: AlbumUserRole.Viewer });

      await expect(ctx.get(AlbumRepository).getCountryCounts(user.id)).resolves.toEqual([
        { albumId: album.id, country: 'France', assetCount: 1 },
        { albumId: album.id, country: 'Italy', assetCount: 2 },
      ]);
    });
  });
});

import { Kysely } from 'kysely';
import { AssetVisibility } from 'src/enum.js';
import { LibraryRepository } from 'src/repositories/library.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { StackRepository } from 'src/repositories/stack.repository.js';
import { DB } from 'src/schema/index.js';
import { BaseService } from 'src/services/base.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const setup = () => {
  const { ctx } = newMediumService(BaseService, {
    database: defaultDatabase,
    real: [],
    mock: [LoggingRepository],
  });
  return { ctx, sut: ctx.get(StackRepository) };
};

type Context = ReturnType<typeof setup>['ctx'];

const newPair = async (
  ctx: Context,
  ownerId: string,
  options: {
    jpegVisibility?: AssetVisibility;
    rawVisibility?: AssetVisibility;
    jpegDeletedAt?: Date;
    rawLibraryId?: string;
  } = {},
) => {
  const { asset: jpeg } = await ctx.newAsset({
    ownerId,
    originalFileName: 'IMG_0001.JPG',
    visibility: options.jpegVisibility,
    deletedAt: options.jpegDeletedAt,
  });
  const { asset: raw } = await ctx.newAsset({
    ownerId,
    originalFileName: 'IMG_0001.CR3',
    visibility: options.rawVisibility,
    libraryId: options.rawLibraryId,
  });
  return { jpeg, raw, create: { ownerId, primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] } };
};

const getStacks = (ctx: Context, ownerId: string) =>
  ctx.database.selectFrom('stack').select(['id', 'primaryAssetId']).where('ownerId', '=', ownerId).execute();

const getStackIds = (ctx: Context, assetIds: string[]) =>
  ctx.database
    .selectFrom('asset')
    .select('stackId')
    .where('id', 'in', assetIds)
    .execute()
    .then((rows) => rows.map(({ stackId }) => stackId));

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(StackRepository.name, () => {
  describe('createRawJpegStack', () => {
    it('stacks the pair with the JPEG as primary', async () => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const { jpeg, raw, create } = await newPair(ctx, user.id);

      const stackId = await sut.createRawJpegStack(create);

      expect(stackId).toEqual(expect.any(String));
      await expect(getStacks(ctx, user.id)).resolves.toEqual([{ id: stackId, primaryAssetId: jpeg.id }]);
      await expect(getStackIds(ctx, [jpeg.id, raw.id])).resolves.toEqual([stackId, stackId]);
    });

    it('stacks an archived pair', async () => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const { create } = await newPair(ctx, user.id, {
        jpegVisibility: AssetVisibility.Archive,
        rawVisibility: AssetVisibility.Archive,
      });

      await expect(sut.createRawJpegStack(create)).resolves.toEqual(expect.any(String));
    });

    it('does nothing when the pair is already stacked', async () => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const { jpeg, raw, create } = await newPair(ctx, user.id);
      const { stack } = await ctx.newStack({ ownerId: user.id }, [raw.id, jpeg.id]);

      await expect(sut.createRawJpegStack(create)).resolves.toBeUndefined();

      await expect(getStacks(ctx, user.id)).resolves.toEqual([{ id: stack.id, primaryAssetId: raw.id }]);
      await expect(getStackIds(ctx, [jpeg.id, raw.id])).resolves.toEqual([stack.id, stack.id]);
    });

    it('does nothing when one file is in the trash', async () => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const { jpeg, raw, create } = await newPair(ctx, user.id, { jpegDeletedAt: new Date() });

      await expect(sut.createRawJpegStack(create)).resolves.toBeUndefined();

      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
      await expect(getStackIds(ctx, [jpeg.id, raw.id])).resolves.toEqual([null, null]);
    });

    it('does nothing for files of another user', async () => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const { jpeg, raw, create } = await newPair(ctx, otherUser.id);

      await expect(sut.createRawJpegStack({ ...create, ownerId: user.id })).resolves.toBeUndefined();

      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
      await expect(getStacks(ctx, otherUser.id)).resolves.toEqual([]);
      await expect(getStackIds(ctx, [jpeg.id, raw.id])).resolves.toEqual([null, null]);
    });

    it('does nothing when one file belongs to an external library', async () => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const library = await ctx
        .get(LibraryRepository)
        .create({ ownerId: user.id, name: 'library', importPaths: [], exclusionPatterns: [] });
      const { jpeg, raw, create } = await newPair(ctx, user.id, { rawLibraryId: library.id });

      await expect(sut.createRawJpegStack(create)).resolves.toBeUndefined();

      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
      await expect(getStackIds(ctx, [jpeg.id, raw.id])).resolves.toEqual([null, null]);
    });

    it.each([
      { jpegVisibility: AssetVisibility.Archive, rawVisibility: AssetVisibility.Timeline },
      { jpegVisibility: AssetVisibility.Timeline, rawVisibility: AssetVisibility.Locked },
      { jpegVisibility: AssetVisibility.Hidden, rawVisibility: AssetVisibility.Hidden },
      { jpegVisibility: AssetVisibility.Locked, rawVisibility: AssetVisibility.Locked },
    ])('does nothing for a $jpegVisibility JPEG and a $rawVisibility RAW', async (visibilities) => {
      const { ctx, sut } = setup();
      const { user } = await ctx.newUser();
      const { jpeg, raw, create } = await newPair(ctx, user.id, visibilities);

      await expect(sut.createRawJpegStack(create)).resolves.toBeUndefined();

      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
      await expect(getStackIds(ctx, [jpeg.id, raw.id])).resolves.toEqual([null, null]);
    });
  });
});

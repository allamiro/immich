import { Kysely } from 'kysely';
import { AssetVisibility, JobName, JobStatus, UserMetadataKey } from 'src/enum.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LibraryRepository } from 'src/repositories/library.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { ResourceRepository } from 'src/repositories/resource.repository.js';
import { StackRepository } from 'src/repositories/stack.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { WebsocketRepository } from 'src/repositories/websocket.repository.js';
import { DB } from 'src/schema/index.js';
import { StackRawJpegService } from 'src/services/stack-raw-jpeg.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const setup = () => {
  const medium = newMediumService(StackRawJpegService, {
    database: defaultDatabase,
    real: [LibraryRepository, StackRepository, UserRepository],
    mock: [EventRepository, JobRepository, LoggingRepository, ResourceRepository, WebsocketRepository],
  });
  medium.ctx.getMock(EventRepository).emit.mockResolvedValue();
  medium.ctx.getMock(ResourceRepository).send.mockReturnValue();
  medium.ctx.getMock(WebsocketRepository).clientSend.mockReturnValue();
  return medium;
};

type Context = ReturnType<typeof setup>['ctx'];

const capturedAt = new Date('2026-05-01T10:00:00.000Z');

type PhotoOptions = {
  dateTimeOriginal?: Date;
  localDateTime?: Date;
  make?: string;
  model?: string;
  visibility?: AssetVisibility;
  deletedAt?: Date;
  libraryId?: string;
  originalPath?: string;
};

const newPhoto = async (
  ctx: Context,
  ownerId: string,
  originalFileName: string,
  { dateTimeOriginal = capturedAt, localDateTime = dateTimeOriginal, make, model, ...assetOptions }: PhotoOptions = {},
) => {
  const { asset } = await ctx.newAsset({
    ownerId,
    originalFileName,
    originalPath: `/data/upload/${ownerId}/${originalFileName}`,
    fileCreatedAt: dateTimeOriginal,
    localDateTime,
    ...assetOptions,
  });
  await ctx.newExif({ assetId: asset.id, dateTimeOriginal, make, model });
  return asset;
};

const newLibrary = (ctx: Context, ownerId: string) =>
  ctx.get(LibraryRepository).create({ ownerId, name: 'library', importPaths: [], exclusionPatterns: [] });

const getStacks = (ctx: Context, ownerId: string) =>
  ctx.database.selectFrom('stack').select(['id', 'primaryAssetId']).where('ownerId', '=', ownerId).execute();

const getStackId = async (ctx: Context, assetId: string) => {
  const { stackId } = await ctx.database
    .selectFrom('asset')
    .select('stackId')
    .where('id', '=', assetId)
    .executeTakeFirstOrThrow();
  return stackId;
};

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
});

describe(StackRawJpegService.name, () => {
  describe('handleStackRawJpeg', () => {
    it('stacks a RAW and JPEG pair with the JPEG as primary', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0001.CR3');
      const jpeg = await newPhoto(ctx, user.id, 'img_0001.jpg', { dateTimeOriginal: new Date('2026-05-01T10:00:01Z') });

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Success);

      const stacks = await getStacks(ctx, user.id);
      expect(stacks).toEqual([{ id: expect.any(String), primaryAssetId: jpeg.id }]);
      await expect(getStackId(ctx, raw.id)).resolves.toBe(stacks[0].id);
      await expect(getStackId(ctx, jpeg.id)).resolves.toBe(stacks[0].id);
    });

    it('does not create a second stack when it runs again for either file', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0002.NEF');
      const jpeg = await newPhoto(ctx, user.id, 'IMG_0002.JPG');

      await sut.handleStackRawJpeg({ id: raw.id });
      const [stack] = await getStacks(ctx, user.id);

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);
      await expect(sut.handleStackRawJpeg({ id: jpeg.id })).resolves.toBe(JobStatus.Skipped);

      await expect(getStacks(ctx, user.id)).resolves.toEqual([stack]);
    });

    it('creates one stack when both files are checked at the same time', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0003.ARW');
      const jpeg = await newPhoto(ctx, user.id, 'IMG_0003.JPG');

      const results = await Promise.all([
        sut.handleStackRawJpeg({ id: raw.id }),
        sut.handleStackRawJpeg({ id: jpeg.id }),
      ]);

      expect(results.toSorted()).toEqual([JobStatus.Skipped, JobStatus.Success]);
      await expect(getStacks(ctx, user.id)).resolves.toEqual([{ id: expect.any(String), primaryAssetId: jpeg.id }]);
    });

    it('stacks a DNG and HEIC pair', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const dng = await newPhoto(ctx, user.id, 'IMG_0004.DNG');
      const heic = await newPhoto(ctx, user.id, 'IMG_0004.HEIC');

      await expect(sut.handleStackRawJpeg({ id: heic.id })).resolves.toBe(JobStatus.Success);

      await expect(getStacks(ctx, user.id)).resolves.toEqual([{ id: expect.any(String), primaryAssetId: heic.id }]);
      await expect(getStackId(ctx, dng.id)).resolves.not.toBeNull();
    });

    it('leaves an existing stack alone', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0005.CR3');
      const jpeg = await newPhoto(ctx, user.id, 'IMG_0005.JPG');
      const other = await newPhoto(ctx, user.id, 'IMG_0006.JPG');
      await ctx.newStack({ ownerId: user.id }, [other.id, jpeg.id]);
      const before = await getStacks(ctx, user.id);

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);

      await expect(getStacks(ctx, user.id)).resolves.toEqual(before);
      await expect(getStackId(ctx, raw.id)).resolves.toBeNull();
    });

    it('does not pair files taken at different times', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0007.CR3');
      await newPhoto(ctx, user.id, 'IMG_0007.JPG', { dateTimeOriginal: new Date('2026-05-01T10:00:03Z') });

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);
      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
    });

    it('does not pair with a trashed file, a locked file or a file of another user', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const trashedRaw = await newPhoto(ctx, user.id, 'IMG_0008.CR3');
      await newPhoto(ctx, user.id, 'IMG_0008.JPG', { deletedAt: new Date() });
      const lockedRaw = await newPhoto(ctx, user.id, 'IMG_0009.CR3');
      await newPhoto(ctx, user.id, 'IMG_0009.JPG', { visibility: AssetVisibility.Locked });
      const otherRaw = await newPhoto(ctx, user.id, 'IMG_0010.CR3');
      await newPhoto(ctx, otherUser.id, 'IMG_0010.JPG');

      for (const raw of [trashedRaw, lockedRaw, otherRaw]) {
        await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);
      }

      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
      await expect(getStacks(ctx, otherUser.id)).resolves.toEqual([]);
    });

    it('does nothing when three files share the name and time', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0011.CR3');
      await newPhoto(ctx, user.id, 'IMG_0011.JPG');
      await newPhoto(ctx, user.id, 'IMG_0011.HEIC');

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);
      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
    });

    it('stacks an archived pair but not an archived file with one in the timeline', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const archivedRaw = await newPhoto(ctx, user.id, 'IMG_0020.CR3', { visibility: AssetVisibility.Archive });
      const archivedJpeg = await newPhoto(ctx, user.id, 'IMG_0020.JPG', { visibility: AssetVisibility.Archive });
      const mixedRaw = await newPhoto(ctx, user.id, 'IMG_0021.CR3', { visibility: AssetVisibility.Archive });
      await newPhoto(ctx, user.id, 'IMG_0021.JPG');

      await expect(sut.handleStackRawJpeg({ id: archivedRaw.id })).resolves.toBe(JobStatus.Success);
      await expect(sut.handleStackRawJpeg({ id: mixedRaw.id })).resolves.toBe(JobStatus.Skipped);

      await expect(getStacks(ctx, user.id)).resolves.toEqual([
        { id: expect.any(String), primaryAssetId: archivedJpeg.id },
      ]);
    });

    it('never stacks files of an external library', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const library = await newLibrary(ctx, user.id);
      const libraryRaw = await newPhoto(ctx, user.id, 'IMG_0022.CR3', { libraryId: library.id });
      const libraryJpeg = await newPhoto(ctx, user.id, 'IMG_0022.JPG', { libraryId: library.id });
      const uploadedRaw = await newPhoto(ctx, user.id, 'IMG_0023.CR3');
      await newPhoto(ctx, user.id, 'IMG_0023.JPG', { libraryId: library.id });

      for (const asset of [libraryRaw, libraryJpeg, uploadedRaw]) {
        await expect(sut.handleStackRawJpeg({ id: asset.id })).resolves.toBe(JobStatus.Skipped);
      }

      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
    });

    it.each([
      { trigger: 'rawA', name: 'IMG_0027' },
      { trigger: 'jpeg', name: 'IMG_0028' },
      { trigger: 'rawB', name: 'IMG_0029' },
    ] as const)(
      'does nothing from $trigger when the JPEG also matches a second RAW within two seconds',
      async ({ trigger, name }) => {
        const { sut, ctx } = setup();
        const { user } = await ctx.newUser();
        const assets = {
          rawA: await newPhoto(ctx, user.id, `${name}.CR3`),
          jpeg: await newPhoto(ctx, user.id, `${name}.JPG`, { dateTimeOriginal: new Date('2026-05-01T10:00:01.500Z') }),
          rawB: await newPhoto(ctx, user.id, `${name}.CR3`, { dateTimeOriginal: new Date('2026-05-01T10:00:03Z') }),
        };

        await expect(sut.handleStackRawJpeg({ id: assets[trigger].id })).resolves.toBe(JobStatus.Skipped);
        await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
      },
    );

    it('stacks a pair when only one file has a time zone', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0024.CR3', {
        dateTimeOriginal: new Date('2026-05-01T08:00:00Z'),
        localDateTime: capturedAt,
      });
      const jpeg = await newPhoto(ctx, user.id, 'IMG_0024.JPG');

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Success);
      await expect(getStacks(ctx, user.id)).resolves.toEqual([{ id: expect.any(String), primaryAssetId: jpeg.id }]);
    });

    it('does not stack a Photoshop file with a JPEG', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const psd = await newPhoto(ctx, user.id, 'IMG_0025.psd');
      const jpeg = await newPhoto(ctx, user.id, 'IMG_0025.jpg');

      await expect(sut.handleStackRawJpeg({ id: psd.id })).resolves.toBe(JobStatus.Skipped);
      await expect(sut.handleStackRawJpeg({ id: jpeg.id })).resolves.toBe(JobStatus.Skipped);
      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
    });

    it('does not stack files from different cameras', async () => {
      const { sut, ctx } = setup();
      const { user } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0026.CR3', { make: 'Canon', model: 'Canon EOS R6' });
      await newPhoto(ctx, user.id, 'IMG_0026.JPG', { make: 'Canon', model: 'Canon EOS R5' });

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);
      await expect(getStacks(ctx, user.id)).resolves.toEqual([]);
    });
  });

  describe('handleQueueAll', () => {
    it('queues the unstacked RAW files of that user only', async () => {
      const { sut, ctx } = setup();
      const job = ctx.getMock(JobRepository);
      job.queueAll.mockResolvedValue();
      const { user } = await ctx.newUser();
      const { user: otherUser } = await ctx.newUser();
      const raw = await newPhoto(ctx, user.id, 'IMG_0012.CR3');
      await newPhoto(ctx, user.id, 'IMG_0012.JPG');
      const stackedRaw = await newPhoto(ctx, user.id, 'IMG_0013.CR3');
      const stackedJpeg = await newPhoto(ctx, user.id, 'IMG_0013.JPG');
      await ctx.newStack({ ownerId: user.id }, [stackedJpeg.id, stackedRaw.id]);
      await newPhoto(ctx, user.id, 'IMG_0014.CR3', { visibility: AssetVisibility.Locked });
      await newPhoto(ctx, otherUser.id, 'IMG_0015.CR3');
      await newPhoto(ctx, user.id, 'IMG_0016.psd');
      const library = await newLibrary(ctx, user.id);
      await newPhoto(ctx, user.id, 'IMG_0017.CR3', { libraryId: library.id });

      await expect(sut.handleQueueAll({ userId: user.id })).resolves.toBe(JobStatus.Success);

      expect(job.queueAll).toHaveBeenCalledWith([{ name: JobName.StackRawJpeg, data: { id: raw.id } }]);
    });
  });

  describe('onAssetMetadataExtracted', () => {
    it('queues a check only for users who turned it on', async () => {
      const { sut, ctx } = setup();
      const job = ctx.getMock(JobRepository);
      job.queue.mockResolvedValue();
      const { user: optedIn } = await ctx.newUser();
      const { user: optedOut } = await ctx.newUser();
      await ctx.get(UserRepository).upsertMetadata(optedIn.id, {
        key: UserMetadataKey.Preferences,
        value: { stacks: { autoStackRawJpeg: true } },
      });

      const optedOutRaw = await newPhoto(ctx, optedOut.id, 'IMG_0032.CR3');
      const optedInRaw = await newPhoto(ctx, optedIn.id, 'IMG_0033.CR3');

      await sut.onAssetMetadataExtracted({ assetId: optedOutRaw.id, userId: optedOut.id, source: 'upload' });
      expect(job.queue).not.toHaveBeenCalled();

      await sut.onAssetMetadataExtracted({ assetId: optedInRaw.id, userId: optedIn.id, source: 'upload' });
      expect(job.queue).toHaveBeenCalledWith({ name: JobName.StackRawJpeg, data: { id: optedInRaw.id } });
    });

    it('ignores files of an external library', async () => {
      const { sut, ctx } = setup();
      const job = ctx.getMock(JobRepository);
      job.queue.mockResolvedValue();
      const { user } = await ctx.newUser();
      await ctx.get(UserRepository).upsertMetadata(user.id, {
        key: UserMetadataKey.Preferences,
        value: { stacks: { autoStackRawJpeg: true } },
      });
      const library = await newLibrary(ctx, user.id);
      const libraryRaw = await newPhoto(ctx, user.id, 'IMG_0030.CR3', { libraryId: library.id });
      const uploadedRaw = await newPhoto(ctx, user.id, 'IMG_0031.CR3');

      await sut.onAssetMetadataExtracted({ assetId: libraryRaw.id, userId: user.id, source: 'upload' });
      expect(job.queue).not.toHaveBeenCalled();

      await sut.onAssetMetadataExtracted({ assetId: uploadedRaw.id, userId: user.id, source: 'upload' });
      expect(job.queue).toHaveBeenCalledWith({ name: JobName.StackRawJpeg, data: { id: uploadedRaw.id } });
    });

    it('does not stack a pair again after its metadata is read again', async () => {
      const { sut, ctx } = setup();
      const job = ctx.getMock(JobRepository);
      job.queue.mockResolvedValue();
      const { user } = await ctx.newUser();
      await ctx.get(UserRepository).upsertMetadata(user.id, {
        key: UserMetadataKey.Preferences,
        value: { stacks: { autoStackRawJpeg: true } },
      });

      await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: user.id, source: 'sidecar-write' });
      await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: user.id });

      expect(job.queue).not.toHaveBeenCalled();
    });
  });
});

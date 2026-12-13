import { AssetVisibility, JobName, JobStatus, UserMetadataKey } from 'src/enum.js';
import { Resource } from 'src/resource-paths.js';
import { StackRawJpegService } from 'src/services/stack-raw-jpeg.service.js';
import { RawJpegCandidate } from 'src/utils/raw-jpeg-pair.js';
import { AuthFactory } from 'test/factories/auth.factory.js';
import { newUuid } from 'test/small.factory.js';
import { ServiceMocks, expectResourceEvents, makeStream, newTestService } from 'test/utils.js';

const ownerId = newUuid();
const capturedAt = new Date('2026-05-01T10:00:00.000Z');

const candidate = (originalFileName: string, overrides: Partial<RawJpegCandidate> = {}): RawJpegCandidate => ({
  id: newUuid(),
  ownerId,
  originalFileName,
  libraryId: null,
  visibility: AssetVisibility.Timeline,
  stackId: null,
  deletedAt: null,
  localDateTime: capturedAt,
  dateTimeOriginal: capturedAt,
  make: null,
  model: null,
  ...overrides,
});

describe(StackRawJpegService.name, () => {
  let sut: StackRawJpegService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(StackRawJpegService));
  });

  describe('queueForUser', () => {
    it('queues the job for the authenticated user only', async () => {
      const auth = AuthFactory.create();

      await sut.queueForUser(auth);

      expect(mocks.job.queue).toHaveBeenCalledWith({
        name: JobName.StackRawJpegQueueAll,
        data: { userId: auth.user.id },
      });
    });
  });

  describe('onAssetMetadataExtracted', () => {
    it('does nothing with the default preferences', async () => {
      mocks.user.getMetadata.mockResolvedValue([]);

      await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: ownerId, source: 'upload' });

      expect(mocks.user.getMetadata).toHaveBeenCalledWith(ownerId);
      expect(mocks.job.queue).not.toHaveBeenCalled();
    });

    it('does nothing when the user turned it off', async () => {
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { stacks: { autoStackRawJpeg: false } } },
      ]);

      await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: ownerId, source: 'upload' });

      expect(mocks.job.queue).not.toHaveBeenCalled();
    });

    it('queues a check for the asset when the user opted in', async () => {
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { stacks: { autoStackRawJpeg: true } } },
      ]);
      mocks.stack.getForRawJpegStack.mockResolvedValue(candidate('IMG_0001.CR3', { id: 'asset-1' }));

      await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: ownerId, source: 'upload' });

      expect(mocks.job.queue).toHaveBeenCalledWith({ name: JobName.StackRawJpeg, data: { id: 'asset-1' } });
    });

    it('does nothing for a file of an external library', async () => {
      mocks.user.getMetadata.mockResolvedValue([
        { key: UserMetadataKey.Preferences, value: { stacks: { autoStackRawJpeg: true } } },
      ]);
      mocks.stack.getForRawJpegStack.mockResolvedValue(
        candidate('IMG_0001.CR3', { id: 'asset-1', libraryId: newUuid() }),
      );

      await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: ownerId, source: 'upload' });

      expect(mocks.job.queue).not.toHaveBeenCalled();
    });

    it.each(['sidecar-write', 'copy', 'edit', undefined] as const)(
      'does nothing when metadata was read again after %s',
      async (source) => {
        mocks.user.getMetadata.mockResolvedValue([
          { key: UserMetadataKey.Preferences, value: { stacks: { autoStackRawJpeg: true } } },
        ]);

        await sut.onAssetMetadataExtracted({ assetId: 'asset-1', userId: ownerId, source });

        expect(mocks.user.getMetadata).not.toHaveBeenCalled();
        expect(mocks.job.queue).not.toHaveBeenCalled();
      },
    );
  });

  describe('handleQueueAll', () => {
    it('queues a check for every unstacked RAW file of the user', async () => {
      const raw = candidate('IMG_0001.CR3');
      const dng = candidate('IMG_0002.dng');
      mocks.stack.streamUnstackedImages.mockReturnValue(makeStream([raw, dng]));

      await expect(sut.handleQueueAll({ userId: ownerId })).resolves.toBe(JobStatus.Success);

      const [, extensions] = mocks.stack.streamUnstackedImages.mock.calls[0];
      expect(mocks.stack.streamUnstackedImages).toHaveBeenCalledWith(ownerId, expect.any(Array));
      expect(extensions).toEqual(expect.arrayContaining(['.cr2', '.cr3', '.dng', '.nef', '.arw']));
      expect(extensions).not.toContain('.psd');
      expect(extensions).not.toContain('.cin');
      expect(extensions).not.toContain('.jpg');
      expect(mocks.job.queueAll).toHaveBeenCalledWith([
        { name: JobName.StackRawJpeg, data: { id: raw.id } },
        { name: JobName.StackRawJpeg, data: { id: dng.id } },
      ]);
    });
  });

  describe('handleStackRawJpeg', () => {
    it('stacks a RAW and JPEG pair with the JPEG as primary', async () => {
      const raw = candidate('IMG_0001.CR3', { localDateTime: new Date('2026-05-01T12:00:00.000Z') });
      const jpeg = candidate('IMG_0001.JPG', { localDateTime: new Date('2026-05-01T12:00:01.500Z') });
      mocks.stack.getForRawJpegStack.mockResolvedValue(raw);
      mocks.stack.getRawJpegCandidates.mockResolvedValue([raw, jpeg]);
      mocks.stack.createRawJpegStack.mockResolvedValue('stack-1');

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Success);

      expect(mocks.stack.getRawJpegCandidates).toHaveBeenCalledWith({
        ownerId,
        createdAfter: new Date('2026-04-30T07:59:56.000Z'),
        createdBefore: new Date('2026-05-02T12:00:04.000Z'),
        localAfter: new Date('2026-05-01T11:59:56.000Z'),
        localBefore: new Date('2026-05-01T12:00:04.000Z'),
      });
      expect(mocks.stack.createRawJpegStack).toHaveBeenCalledWith({
        ownerId,
        primaryAssetId: jpeg.id,
        assetIds: [jpeg.id, raw.id],
      });
      expectResourceEvents(mocks, { userIds: [ownerId], changed: [Resource.stacks()] });
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith('on_asset_stack_update', ownerId, [jpeg.id, raw.id]);
      expect(mocks.event.emit).toHaveBeenCalledWith('StackCreate', { stackId: 'stack-1', userId: ownerId });
    });

    it('stacks a DNG and HEIC pair starting from the HEIC', async () => {
      const dng = candidate('IMG_0002.DNG');
      const heic = candidate('IMG_0002.HEIC');
      mocks.stack.getForRawJpegStack.mockResolvedValue(heic);
      mocks.stack.getRawJpegCandidates.mockResolvedValue([heic, dng]);
      mocks.stack.createRawJpegStack.mockResolvedValue('stack-2');

      await expect(sut.handleStackRawJpeg({ id: heic.id })).resolves.toBe(JobStatus.Success);

      expect(mocks.stack.createRawJpegStack).toHaveBeenCalledWith({
        ownerId,
        primaryAssetId: heic.id,
        assetIds: [heic.id, dng.id],
      });
    });

    it('skips an asset that no longer exists', async () => {
      mocks.stack.getForRawJpegStack.mockResolvedValue(void 0);

      await expect(sut.handleStackRawJpeg({ id: 'missing' })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.getRawJpegCandidates).not.toHaveBeenCalled();
    });

    it('skips an asset that is already in a stack without looking for a pair', async () => {
      mocks.stack.getForRawJpegStack.mockResolvedValue(candidate('IMG_0001.CR3', { stackId: newUuid() }));

      await expect(sut.handleStackRawJpeg({ id: 'asset-1' })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.getRawJpegCandidates).not.toHaveBeenCalled();
      expect(mocks.stack.createRawJpegStack).not.toHaveBeenCalled();
    });

    it('skips a file that is neither RAW nor JPEG or HEIC', async () => {
      mocks.stack.getForRawJpegStack.mockResolvedValue(candidate('IMG_0001.PNG'));

      await expect(sut.handleStackRawJpeg({ id: 'asset-1' })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.getRawJpegCandidates).not.toHaveBeenCalled();
    });

    it('skips a file of an external library without looking for a pair', async () => {
      mocks.stack.getForRawJpegStack.mockResolvedValue(candidate('IMG_0001.CR3', { libraryId: newUuid() }));

      await expect(sut.handleStackRawJpeg({ id: 'asset-1' })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.getRawJpegCandidates).not.toHaveBeenCalled();
    });

    it('skips an asset without a capture time', async () => {
      mocks.stack.getForRawJpegStack.mockResolvedValue(candidate('IMG_0001.CR3', { dateTimeOriginal: null }));

      await expect(sut.handleStackRawJpeg({ id: 'asset-1' })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.getRawJpegCandidates).not.toHaveBeenCalled();
    });

    it('does not stack when the pair partner is already stacked', async () => {
      const raw = candidate('IMG_0001.CR3');
      mocks.stack.getForRawJpegStack.mockResolvedValue(raw);
      mocks.stack.getRawJpegCandidates.mockResolvedValue([raw, candidate('IMG_0001.JPG', { stackId: newUuid() })]);

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.createRawJpegStack).not.toHaveBeenCalled();
      expect(mocks.resource.send).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
      expect(mocks.websocket.clientSend).not.toHaveBeenCalled();
    });

    it('does not stack when more than two files share the name and time', async () => {
      const raw = candidate('IMG_0001.CR3');
      mocks.stack.getForRawJpegStack.mockResolvedValue(raw);
      mocks.stack.getRawJpegCandidates.mockResolvedValue([raw, candidate('IMG_0001.JPG'), candidate('IMG_0001.HEIC')]);

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.stack.createRawJpegStack).not.toHaveBeenCalled();
    });

    it('does not report a stack when another job stacked the pair first', async () => {
      const raw = candidate('IMG_0001.CR3');
      mocks.stack.getForRawJpegStack.mockResolvedValue(raw);
      mocks.stack.getRawJpegCandidates.mockResolvedValue([raw, candidate('IMG_0001.JPG')]);
      mocks.stack.createRawJpegStack.mockResolvedValue(void 0);

      await expect(sut.handleStackRawJpeg({ id: raw.id })).resolves.toBe(JobStatus.Skipped);

      expect(mocks.resource.send).not.toHaveBeenCalled();
      expect(mocks.event.emit).not.toHaveBeenCalled();
      expect(mocks.websocket.clientSend).not.toHaveBeenCalled();
    });
  });
});

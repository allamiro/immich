import { AssetType, ImmichWorker, JobName, JobStatus, QueueName } from 'src/enum.js';
import { JobService } from 'src/services/job.service.js';
import type { JobItem } from 'src/types.js';
import { AssetFactory } from 'test/factories/asset.factory.js';
import { StackFactory } from 'test/factories/stack.factory.js';
import { newUuid } from 'test/small.factory.js';
import { ServiceMocks, newTestService } from 'test/utils.js';

describe(JobService.name, () => {
  let sut: JobService;
  let mocks: ServiceMocks;

  beforeEach(() => {
    ({ sut, mocks } = newTestService(JobService));

    mocks.config.getWorker.mockReturnValue(ImmichWorker.Microservices);
  });

  it('should work', () => {
    expect(sut).toBeDefined();
  });

  describe('onJobRun', () => {
    it('should queue metadata extraction when a library sidecar check is skipped', async () => {
      const job: JobItem = { name: JobName.SidecarCheck, data: { id: 'asset-1', source: 'upload' } };
      mocks.job.run.mockResolvedValue(JobStatus.Skipped);

      await sut.onJobRun(QueueName.Sidecar, job);

      expect(mocks.job.queue).toHaveBeenCalledExactlyOnceWith({
        name: JobName.AssetExtractMetadata,
        data: job.data,
      });
    });

    it('should process a successful job', async () => {
      mocks.job.run.mockResolvedValue(JobStatus.Success);

      const job: JobItem = { name: JobName.FileDelete, data: { files: ['path/to/file'] } };
      await sut.onJobRun(QueueName.BackgroundTask, job);

      expect(mocks.event.emit).toHaveBeenCalledWith('JobStart', QueueName.BackgroundTask, job);
      expect(mocks.event.emit).toHaveBeenCalledWith('JobSuccess', { job, response: JobStatus.Success });
      expect(mocks.event.emit).toHaveBeenCalledWith('JobComplete', QueueName.BackgroundTask, job);
      expect(mocks.logger.error).not.toHaveBeenCalled();
    });

    it('should emit JobError and rethrow when a job handler throws', async () => {
      const error = new Error('Job execution failed');
      mocks.job.run.mockRejectedValue(error);

      const job: JobItem = { name: JobName.FileDelete, data: { files: ['path/to/file'] } };
      await expect(sut.onJobRun(QueueName.BackgroundTask, job)).rejects.toThrow(error);

      expect(mocks.event.emit).toHaveBeenCalledWith('JobStart', QueueName.BackgroundTask, job);
      expect(mocks.event.emit).toHaveBeenCalledWith('JobError', { job, error });
      expect(mocks.event.emit).toHaveBeenCalledWith('JobComplete', QueueName.BackgroundTask, job);
      expect(mocks.event.emit).not.toHaveBeenCalledWith('JobSuccess', expect.anything());
    });

    it.each([JobStatus.Success, JobStatus.Skipped])(
      'should queue metadata extraction after a %s sidecar check and preserve its source',
      async (status) => {
        mocks.job.run.mockResolvedValue(status);
        const job: JobItem = { name: JobName.SidecarCheck, data: { id: 'asset-1', source: 'upload' } };

        await sut.onJobRun(QueueName.Sidecar, job);

        expect(mocks.job.queue).toHaveBeenCalledExactlyOnceWith({
          name: JobName.AssetExtractMetadata,
          data: { id: 'asset-1', source: 'upload' },
        });
        expect(mocks.job.queueAll).not.toHaveBeenCalled();
      },
    );

    it.each([{ id: 'asset-1', force: false }, { id: 'asset-1' }])(
      'should not queue metadata extraction when sidecar discovery finds nothing (%o)',
      async (data) => {
        mocks.job.run.mockResolvedValue(JobStatus.Skipped);

        await sut.onJobRun(QueueName.Sidecar, { name: JobName.SidecarCheck, data });

        expect(mocks.job.queue).not.toHaveBeenCalled();
        expect(mocks.job.queueAll).not.toHaveBeenCalled();
      },
    );

    it('should queue metadata extraction when sidecar discovery links a new sidecar', async () => {
      mocks.job.run.mockResolvedValue(JobStatus.Success);

      await sut.onJobRun(QueueName.Sidecar, { name: JobName.SidecarCheck, data: { id: 'asset-1', force: false } });

      expect(mocks.job.queue).toHaveBeenCalledExactlyOnceWith({
        name: JobName.AssetExtractMetadata,
        data: { id: 'asset-1' },
      });
    });

    it('should queue metadata extraction after a skipped sidecar sync', async () => {
      mocks.job.run.mockResolvedValue(JobStatus.Skipped);

      await sut.onJobRun(QueueName.Sidecar, { name: JobName.SidecarCheck, data: { id: 'asset-1', force: true } });

      expect(mocks.job.queue).toHaveBeenCalledExactlyOnceWith({
        name: JobName.AssetExtractMetadata,
        data: { id: 'asset-1' },
      });
    });

    it('should not queue metadata extraction after a failed sidecar check', async () => {
      mocks.job.run.mockResolvedValue(JobStatus.Failed);

      await sut.onJobRun(QueueName.Sidecar, { name: JobName.SidecarCheck, data: { id: 'asset-1', source: 'upload' } });

      expect(mocks.job.queue).not.toHaveBeenCalled();
      expect(mocks.job.queueAll).not.toHaveBeenCalled();
    });

    it('should send an uploaded asset without a stack when it is not stacked', async () => {
      const asset = AssetFactory.create();
      mocks.asset.getByIdsWithAllRelationsButStacks.mockResolvedValue([asset as any]);
      mocks.asset.getById.mockResolvedValue(asset as any);
      mocks.job.run.mockResolvedValue(JobStatus.Success);

      await sut.onJobRun(QueueName.ThumbnailGeneration, {
        name: JobName.AssetGenerateThumbnails,
        data: { id: asset.id, source: 'upload' },
      });

      expect(mocks.stack.getById).not.toHaveBeenCalled();
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_upload_success',
        asset.ownerId,
        expect.objectContaining({ id: asset.id, stack: null }),
      );
    });

    it('should send the stack of an uploaded asset that is already stacked', async () => {
      const stackId = newUuid();
      const stack = StackFactory.from({ id: stackId }).primaryAsset({ stackId }).asset({ stackId }).build();
      const [primaryAsset, otherAsset] = stack.assets;
      mocks.asset.getByIdsWithAllRelationsButStacks.mockResolvedValue([otherAsset as any]);
      mocks.asset.getById.mockResolvedValue(otherAsset as any);
      mocks.stack.getById.mockResolvedValue(stack as any);
      mocks.job.run.mockResolvedValue(JobStatus.Success);

      await sut.onJobRun(QueueName.ThumbnailGeneration, {
        name: JobName.AssetGenerateThumbnails,
        data: { id: otherAsset.id, source: 'upload' },
      });

      expect(mocks.stack.getById).toHaveBeenCalledWith(stack.id);
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_upload_success',
        otherAsset.ownerId,
        expect.objectContaining({
          id: otherAsset.id,
          stack: { id: stack.id, primaryAssetId: primaryAsset.id, assetCount: 2 },
        }),
      );
    });

    it('should send the stack of an uploaded asset that was stacked after it was read', async () => {
      const stackId = newUuid();
      const stack = StackFactory.from({ id: stackId }).primaryAsset({ stackId }).asset({ stackId }).build();
      const [primaryAsset, otherAsset] = stack.assets;
      const unstackedAsset = { ...otherAsset, stackId: null };
      mocks.asset.getByIdsWithAllRelationsButStacks.mockResolvedValue([unstackedAsset as any]);
      mocks.job.queueAll.mockImplementation(() => {
        mocks.asset.getById.mockResolvedValue(otherAsset as any);
        return Promise.resolve();
      });
      mocks.stack.getById.mockResolvedValue(stack as any);
      mocks.job.run.mockResolvedValue(JobStatus.Success);

      await sut.onJobRun(QueueName.ThumbnailGeneration, {
        name: JobName.AssetGenerateThumbnails,
        data: { id: otherAsset.id, source: 'upload' },
      });

      expect(mocks.stack.getById).toHaveBeenCalledWith(stack.id);
      expect(mocks.websocket.clientSend).toHaveBeenCalledWith(
        'on_upload_success',
        otherAsset.ownerId,
        expect.objectContaining({
          id: otherAsset.id,
          stack: { id: stack.id, primaryAssetId: primaryAsset.id, assetCount: 2 },
        }),
      );
    });

    const tests: Array<{ item: JobItem; jobs: JobName[]; stub?: any }> = [
      {
        item: { name: JobName.StorageTemplateMigrationSingle, data: { id: 'asset-1', source: 'upload' } },
        jobs: [JobName.AssetGenerateThumbnails],
      },
      {
        item: { name: JobName.StorageTemplateMigrationSingle, data: { id: 'asset-1' } },
        jobs: [],
      },
      {
        item: { name: JobName.PersonGenerateThumbnail, data: { ownerId: 'owner-1', personGroupId: 'person-group-1' } },
        jobs: [],
      },
      {
        item: { name: JobName.AssetGenerateThumbnails, data: { id: 'asset-1' } },
        jobs: [],
        stub: [AssetFactory.create({ id: 'asset-1' })],
      },
      {
        item: { name: JobName.AssetGenerateThumbnails, data: { id: 'asset-1' } },
        jobs: [],
        stub: [AssetFactory.create({ id: 'asset-1', type: AssetType.Video })],
      },
      {
        item: { name: JobName.AssetGenerateThumbnails, data: { id: 'asset-1', source: 'upload' } },
        jobs: [JobName.SmartSearch, JobName.AssetDetectFaces, JobName.Ocr],
        stub: [AssetFactory.create({ id: 'asset-1', livePhotoVideoId: newUuid() })],
      },
      {
        item: { name: JobName.AssetGenerateThumbnails, data: { id: 'asset-1', source: 'upload' } },
        jobs: [JobName.SmartSearch, JobName.AssetDetectFaces, JobName.Ocr, JobName.AssetEncodeVideo],
        stub: [AssetFactory.create({ id: 'asset-1', type: AssetType.Video })],
      },
      {
        item: { name: JobName.SmartSearch, data: { id: 'asset-1' } },
        jobs: [],
      },
      {
        item: { name: JobName.AssetDetectFaces, data: { id: 'asset-1' } },
        jobs: [],
      },
      {
        item: { name: JobName.FacialRecognition, data: { id: 'asset-1' } },
        jobs: [],
      },
    ];

    for (const { item, jobs, stub } of tests) {
      it(`should queue ${jobs.length} jobs when a ${item.name} job finishes successfully`, async () => {
        if (stub) {
          mocks.asset.getById.mockResolvedValue(stub[0]);
          mocks.asset.getByIdsWithAllRelationsButStacks.mockResolvedValue(stub);
        }

        mocks.job.run.mockResolvedValue(JobStatus.Success);

        await sut.onJobRun(QueueName.BackgroundTask, item);

        if (jobs.length > 1) {
          expect(mocks.job.queueAll).toHaveBeenCalledWith(
            jobs.map((jobName) => ({ name: jobName, data: expect.anything() })),
          );
        } else {
          expect(mocks.job.queue).toHaveBeenCalledTimes(jobs.length);
          for (const jobName of jobs) {
            expect(mocks.job.queue).toHaveBeenCalledWith({ name: jobName, data: expect.anything() });
          }
        }
      });

      it(`should not queue any jobs when ${item.name} fails`, async () => {
        mocks.job.run.mockResolvedValue(JobStatus.Failed);

        await sut.onJobRun(QueueName.BackgroundTask, item);

        expect(mocks.job.queueAll).not.toHaveBeenCalled();
      });
    }
  });
});

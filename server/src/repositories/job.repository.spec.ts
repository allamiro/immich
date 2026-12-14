import { ModuleRef } from '@nestjs/core';
import { Queue } from 'bullmq';
import { JobName, QueueName } from 'src/enum.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';
import { EventRepository } from 'src/repositories/event.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { getMocks } from 'test/utils.js';

const newJobRepository = (queue: Partial<Pick<Queue, 'add' | 'addBulk'>>) => {
  const moduleRef = { get: () => queue } as unknown as ModuleRef;
  const { config, event, logger } = getMocks();
  return new JobRepository(
    moduleRef,
    config as unknown as ConfigRepository,
    event as unknown as EventRepository,
    logger as unknown as LoggingRepository,
  );
};

describe(JobRepository.name, () => {
  describe('queue', () => {
    it('should queue stacking existing RAW and JPEG pairs once per user', async () => {
      const queue = { add: vitest.fn(), addBulk: vitest.fn() };
      const sut = newJobRepository(queue);
      Object.assign(sut, {
        handlers: { [JobName.StackRawJpegQueueAll]: { queueName: QueueName.BackgroundTask } },
      });

      await sut.queue({ name: JobName.StackRawJpegQueueAll, data: { userId: 'user-1' } });

      expect(queue.add).toHaveBeenCalledWith(
        JobName.StackRawJpegQueueAll,
        { userId: 'user-1' },
        { deduplication: { id: `${JobName.StackRawJpegQueueAll}/user-1` } },
      );
      expect(queue.addBulk).not.toHaveBeenCalled();
    });
  });
});

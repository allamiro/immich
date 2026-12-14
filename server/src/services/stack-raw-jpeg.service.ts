import { Injectable } from '@nestjs/common';
import { OnEvent, OnJob } from 'src/decorators.js';
import { AuthDto } from 'src/dtos/auth.dto.js';
import { JobName, JobStatus, QueueName } from 'src/enum.js';
import type { ArgOf } from 'src/repositories/event.repository.js';
import { Resource } from 'src/resource-paths.js';
import { BaseService } from 'src/services/base.service.js';
import type { JobOf } from 'src/types.js';
import { batched } from 'src/utils/misc.js';
import { getPreferences } from 'src/utils/preferences.js';
import {
  RAW_JPEG_CANDIDATE_WINDOW_MS,
  RAW_JPEG_MAX_TIME_ZONE_DIFFERENCE_MS,
  findRawJpegPair,
  isRawJpegPairable,
  rawJpegRawExtensions,
} from 'src/utils/raw-jpeg-pair.js';

@Injectable()
export class StackRawJpegService extends BaseService {
  async queueForUser(auth: AuthDto): Promise<void> {
    await this.jobRepository.queue({ name: JobName.StackRawJpegQueueAll, data: { userId: auth.user.id } });
  }

  @OnEvent({ name: 'AssetMetadataExtracted' })
  async onAssetMetadataExtracted({ assetId, userId, source }: ArgOf<'AssetMetadataExtracted'>) {
    if (source !== 'upload') {
      return;
    }

    const metadata = await this.userRepository.getMetadata(userId);
    if (!getPreferences(metadata).stacks.autoStackRawJpeg) {
      return;
    }

    const asset = await this.stackRepository.getForRawJpegStack(assetId);
    if (!asset || asset.libraryId !== null) {
      return;
    }

    await this.jobRepository.queue({ name: JobName.StackRawJpeg, data: { id: assetId } });
  }

  @OnJob({ name: JobName.StackRawJpegQueueAll, queue: QueueName.BackgroundTask })
  async handleQueueAll({ userId }: JobOf<JobName.StackRawJpegQueueAll>): Promise<JobStatus> {
    const raws = this.stackRepository.streamUnstackedImages(userId, rawJpegRawExtensions);
    for await (const assets of batched(raws)) {
      await this.jobRepository.queueAll(assets.map(({ id }) => ({ name: JobName.StackRawJpeg, data: { id } })));
    }

    return JobStatus.Success;
  }

  @OnJob({ name: JobName.StackRawJpeg, queue: QueueName.BackgroundTask })
  async handleStackRawJpeg({ id }: JobOf<JobName.StackRawJpeg>): Promise<JobStatus> {
    const asset = await this.stackRepository.getForRawJpegStack(id);
    if (
      !asset?.dateTimeOriginal ||
      asset.stackId ||
      asset.libraryId !== null ||
      !isRawJpegPairable(asset.originalFileName)
    ) {
      return JobStatus.Skipped;
    }

    const capturedAt = asset.dateTimeOriginal.getTime();
    const capturedAtLocal = asset.localDateTime.getTime();
    const createdWindow = RAW_JPEG_MAX_TIME_ZONE_DIFFERENCE_MS + RAW_JPEG_CANDIDATE_WINDOW_MS;
    const candidates = await this.stackRepository.getRawJpegCandidates({
      ownerId: asset.ownerId,
      createdAfter: new Date(capturedAt - createdWindow),
      createdBefore: new Date(capturedAt + createdWindow),
      localAfter: new Date(capturedAtLocal - RAW_JPEG_CANDIDATE_WINDOW_MS),
      localBefore: new Date(capturedAtLocal + RAW_JPEG_CANDIDATE_WINDOW_MS),
    });

    const pair = findRawJpegPair(asset, candidates);
    if (!pair) {
      return JobStatus.Skipped;
    }

    const stackId = await this.stackRepository.createRawJpegStack({ ownerId: asset.ownerId, ...pair });
    if (!stackId) {
      return JobStatus.Skipped;
    }

    this.logger.debug(`Stacked RAW and JPEG pair ${pair.assetIds.join(', ')} as stack ${stackId}`);
    this.resourceRepository.send({ userIds: [asset.ownerId], changed: [Resource.stacks()] });
    this.websocketRepository.clientSend('on_asset_stack_update', asset.ownerId, pair.assetIds);
    await this.eventRepository.emit('StackCreate', { stackId, userId: asset.ownerId });

    return JobStatus.Success;
  }
}

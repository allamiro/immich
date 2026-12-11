import { test } from '#test/unit/fixtures.ts';
import type { Mock } from '#test/unit/mocks/mock.ts';
import { AssetVisibility, type TimeBucketAssetResponseDto } from '@immich/sdk';
import { describe, expect } from 'vitest';
import { TimelineManager } from './timeline-manager.svelte';

type ServerAsset = { id: string; fileCreatedAt: string; localOffsetHours: number };

const toBucket = (assets: ServerAsset[]): TimeBucketAssetResponseDto => ({
  city: assets.map(() => null),
  country: assets.map(() => null),
  duration: assets.map(() => null),
  id: assets.map(({ id }) => id),
  visibility: assets.map(() => AssetVisibility.Timeline),
  isFavorite: assets.map(() => false),
  isImage: assets.map(() => true),
  isTrashed: assets.map(() => false),
  livePhotoVideoId: assets.map(() => null),
  fileCreatedAt: assets.map(({ fileCreatedAt }) => fileCreatedAt),
  localOffsetHours: assets.map(({ localOffsetHours }) => localOffsetHours),
  createdAt: assets.map(({ fileCreatedAt }) => fileCreatedAt),
  ownerId: assets.map(() => 'owner'),
  projectionType: assets.map(() => null),
  ratio: assets.map(() => 1),
  stack: assets.map(() => null),
  thumbhash: assets.map(() => null),
});

const buckets: Record<string, ServerAsset[]> = {
  '2024-07-01T00:00:00.000Z': [{ id: 'newer', fileCreatedAt: '2024-07-01T12:00:00.000Z', localOffsetHours: 0 }],
  '2024-06-01T00:00:00.000Z': [
    { id: 'taken-at-home', fileCreatedAt: '2024-06-15T09:00:00.000Z', localOffsetHours: 0 },
    { id: 'taken-abroad', fileCreatedAt: '2024-06-15T08:00:00.000Z', localOffsetHours: 2 },
    { id: 'same-time-later', fileCreatedAt: '2024-06-10T12:00:00.000Z', localOffsetHours: 0 },
    { id: 'same-time-earlier', fileCreatedAt: '2024-06-10T11:00:00.000Z', localOffsetHours: 1 },
    { id: 'burst-first', fileCreatedAt: '2024-06-05T10:00:00.000Z', localOffsetHours: 0 },
    { id: 'burst-middle', fileCreatedAt: '2024-06-05T10:00:00.000Z', localOffsetHours: 0 },
    { id: 'burst-last', fileCreatedAt: '2024-06-05T10:00:00.000Z', localOffsetHours: 0 },
  ],
  '2024-05-01T00:00:00.000Z': [{ id: 'older', fileCreatedAt: '2024-05-01T12:00:00.000Z', localOffsetHours: 0 }],
  '2024-01-01T00:00:00.000Z': [{ id: 'oldest', fileCreatedAt: '2024-01-01T12:00:00.000Z', localOffsetHours: 0 }],
};

const displayOrder = Object.values(buckets).flatMap((assets) => assets.map(({ id }) => id));

const newTimeline = async (api: Mock['api']) => {
  api.on({
    getTimeBuckets: () => ({
      json: Object.entries(buckets).map(([timeBucket, assets]) => ({ timeBucket, count: assets.length })),
    }),
    getTimeBucket: ({ params }) => ({ json: toBucket(buckets[params.timeBucket]) }),
  });
  const timelineManager = new TimelineManager();
  await timelineManager.updateViewport({ width: 1588, height: 1000 });
  for (const timeBucket of Object.keys(buckets)) {
    const date = new Date(timeBucket);
    await timelineManager.loadTimelineMonth({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 });
  }
  return timelineManager;
};

const rangeIds = async (timelineManager: TimelineManager, start: string, end: string) => {
  const range = await timelineManager.retrieveRange({ id: start }, { id: end });
  return range.map(({ id }) => id);
};

const between = (start: string, end: string) =>
  displayOrder.slice(displayOrder.indexOf(start), displayOrder.indexOf(end) + 1);

describe('TimelineManager range selection', () => {
  test('shows each day in the order the server sends it', async ({ api }) => {
    const timelineManager = await newTimeline(api);
    const shown = [];
    for await (const asset of timelineManager.assetsIterator()) {
      shown.push(asset.id);
    }

    expect(shown).toEqual(displayOrder);
  });

  test('selects only the shown range when a later-shown asset was taken later in local time', async ({ api }) => {
    const timelineManager = await newTimeline(api);

    await expect(rangeIds(timelineManager, 'taken-at-home', 'taken-abroad')).resolves.toEqual(
      between('taken-at-home', 'taken-abroad'),
    );
    await expect(rangeIds(timelineManager, 'taken-abroad', 'taken-at-home')).resolves.toEqual(
      between('taken-at-home', 'taken-abroad'),
    );
  });

  test('selects only the shown range when both assets were taken at the same local time', async ({ api }) => {
    const timelineManager = await newTimeline(api);

    await expect(rangeIds(timelineManager, 'same-time-earlier', 'same-time-later')).resolves.toEqual(
      between('same-time-later', 'same-time-earlier'),
    );
  });

  test('selects only the neighbours of the middle of three assets taken at the same time', async ({ api }) => {
    const timelineManager = await newTimeline(api);

    await expect(rangeIds(timelineManager, 'burst-middle', 'burst-first')).resolves.toEqual(
      between('burst-first', 'burst-middle'),
    );
    await expect(rangeIds(timelineManager, 'burst-middle', 'burst-last')).resolves.toEqual(
      between('burst-middle', 'burst-last'),
    );
  });

  test('selects every shown asset between two months in either click order', async ({ api }) => {
    const timelineManager = await newTimeline(api);

    await expect(rangeIds(timelineManager, 'oldest', 'taken-abroad')).resolves.toEqual(
      between('taken-abroad', 'oldest'),
    );
    await expect(rangeIds(timelineManager, 'newer', 'older')).resolves.toEqual(between('newer', 'older'));
  });

  test('selects nothing when an end of the range is not in the timeline', async ({ api }) => {
    const timelineManager = await newTimeline(api);

    await expect(rangeIds(timelineManager, 'older', 'missing')).resolves.toEqual([]);
    await expect(rangeIds(timelineManager, 'missing', 'older')).resolves.toEqual([]);
  });
});

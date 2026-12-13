import { localeSetting } from '#lib/stores/preferences.store.ts';
import { groupAssetsByLocalDay, toAssetSections } from '#lib/utils/asset-day-groups.ts';
import { factory } from '#test/unit/factories.ts';
import { AssetOrder, type AssetResponseDto } from '@immich/sdk';
import { Settings } from 'luxon';

const taken = (localDateTime: string, fileCreatedAt = localDateTime) => factory.asset({ localDateTime, fileCreatedAt });

const summarize = (groups: ReturnType<typeof groupAssetsByLocalDay>) =>
  groups.map(({ title, assets }) => ({ title, ids: assets.map(({ id }) => id) }));

const ids = (...assets: AssetResponseDto[]) => assets.map(({ id }) => id);

describe('groupAssetsByLocalDay', () => {
  let defaultZone: typeof Settings.defaultZone;

  beforeAll(() => {
    vi.useFakeTimers();
    defaultZone = Settings.defaultZone;
  });

  beforeEach(() => {
    vi.setSystemTime(new Date('2024-07-27T12:00:00Z'));
    localeSetting.set('en');
  });

  afterEach(() => {
    Settings.defaultZone = defaultZone;
  });

  afterAll(() => {
    vi.useRealTimers();
    localeSetting.set('default');
  });

  it('returns no groups for no assets', () => {
    expect(groupAssetsByLocalDay([], AssetOrder.Desc)).toEqual([]);
  });

  it('splits at local midnight and keeps the order within a day', () => {
    const lateEvening = taken('2023-03-04T23:59:59.000Z');
    const afternoon = taken('2023-03-04T15:00:00.000Z');
    const midnight = taken('2023-03-05T00:00:00.000Z');

    const groups = groupAssetsByLocalDay([midnight, lateEvening, afternoon], AssetOrder.Desc);

    expect(summarize(groups)).toEqual([
      { title: 'Sun, Mar 5, 2023', ids: ids(midnight) },
      { title: 'Sat, Mar 4, 2023', ids: ids(lateEvening, afternoon) },
    ]);
  });

  it('groups by the local date the photo was taken, not the UTC instant', () => {
    const losAngelesEvening = taken('2023-03-04T23:30:00.000Z', '2023-03-05T07:30:00.000Z');
    const berlinNight = taken('2023-03-05T01:00:00.000Z', '2023-03-05T00:00:00.000Z');
    const losAngelesMorning = taken('2023-03-04T08:00:00.000Z', '2023-03-04T16:00:00.000Z');

    const groups = groupAssetsByLocalDay([losAngelesEvening, berlinNight, losAngelesMorning], AssetOrder.Desc);

    expect(summarize(groups)).toEqual([
      { title: 'Sun, Mar 5, 2023', ids: ids(berlinNight) },
      { title: 'Sat, Mar 4, 2023', ids: ids(losAngelesEvening, losAngelesMorning) },
    ]);
  });

  it('does not shift days with the browser time zone', () => {
    Settings.defaultZone = 'Pacific/Kiritimati';
    const ahead = groupAssetsByLocalDay([taken('2023-03-04T23:30:00.000Z')], AssetOrder.Desc);
    Settings.defaultZone = 'Pacific/Pago_Pago';
    const behind = groupAssetsByLocalDay([taken('2023-03-04T00:30:00.000Z')], AssetOrder.Desc);

    expect(ahead.map(({ title }) => title)).toEqual(['Sat, Mar 4, 2023']);
    expect(behind.map(({ title }) => title)).toEqual(['Sat, Mar 4, 2023']);
  });

  it('keeps the same calendar day of different years apart', () => {
    const newYear2024 = taken('2024-01-01T10:00:00.000Z');
    const newYearsEve = taken('2023-12-31T22:00:00.000Z');
    const newYear2022 = taken('2022-01-01T10:00:00.000Z');

    const groups = groupAssetsByLocalDay([newYear2022, newYear2024, newYearsEve], AssetOrder.Desc);

    expect(summarize(groups)).toEqual([
      { title: 'Mon, Jan 1', ids: ids(newYear2024) },
      { title: 'Sun, Dec 31, 2023', ids: ids(newYearsEve) },
      { title: 'Sat, Jan 1, 2022', ids: ids(newYear2022) },
    ]);
  });

  it('puts the oldest day first for ascending order', () => {
    const older = taken('2021-06-01T12:00:00.000Z');
    const newer = taken('2024-07-20T12:00:00.000Z');

    const groups = groupAssetsByLocalDay([older, newer], AssetOrder.Asc);

    expect(summarize(groups)).toEqual([
      { title: 'Tue, Jun 1, 2021', ids: ids(older) },
      { title: 'Sat, Jul 20', ids: ids(newer) },
    ]);
  });

  it('uses the timeline titles for recent days', () => {
    const today = taken('2024-07-27T09:00:00.000Z');
    const yesterday = taken('2024-07-26T09:00:00.000Z');
    const lastWeek = taken('2024-07-22T09:00:00.000Z');

    const groups = groupAssetsByLocalDay([today, yesterday, lastWeek], AssetOrder.Desc);

    expect(groups.map(({ title }) => title)).toEqual(['today', 'yesterday', 'Monday']);
  });
});

describe('toAssetSections', () => {
  const [a, b, c, d] = Array.from({ length: 4 }, () => factory.asset());

  it('is one untitled section without groups', () => {
    expect(toAssetSections([a, b, c], undefined)).toEqual([{ start: 0, end: 3 }]);
  });

  it('marks where each group starts and ends in the list', () => {
    const groups = [
      { title: 'first', assets: [a, b] },
      { title: 'second', assets: [c] },
    ];

    expect(toAssetSections([a, b, c], groups)).toEqual([
      { title: 'first', start: 0, end: 2 },
      { title: 'second', start: 2, end: 3 },
    ]);
  });

  it('follows the list when assets were removed from it', () => {
    const groups = [
      { title: 'first', assets: [a, b] },
      { title: 'second', assets: [c, d] },
    ];

    expect(toAssetSections([b, d], groups)).toEqual([
      { title: 'first', start: 0, end: 1 },
      { title: 'second', start: 1, end: 2 },
    ]);
  });

  it('leaves assets outside every group untitled', () => {
    expect(toAssetSections([a, d], [{ title: 'first', assets: [a] }])).toEqual([
      { title: 'first', start: 0, end: 1 },
      { title: undefined, start: 1, end: 2 },
    ]);
  });
});

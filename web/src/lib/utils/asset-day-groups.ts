import { formatGroupTitle, fromISODateTimeUTCToObject, fromTimelinePlainDate } from '#lib/utils/timeline-util.ts';
import { AssetOrder, type AssetResponseDto } from '@immich/sdk';

export type AssetGroup = {
  title: string;
  assets: AssetResponseDto[];
};

type AssetDayGroup = AssetGroup & { sortKey: number };

const toLocalDay = (asset: AssetResponseDto) => {
  const { year, month, day } = fromISODateTimeUTCToObject(asset.localDateTime);
  return { year, month, day };
};

export const groupAssetsByLocalDay = (assets: AssetResponseDto[], order: AssetOrder): AssetGroup[] => {
  const groups = new Map<number, AssetDayGroup>();

  for (const asset of assets) {
    const localDay = toLocalDay(asset);
    const sortKey = localDay.year * 10_000 + localDay.month * 100 + localDay.day;
    let group = groups.get(sortKey);
    if (!group) {
      group = { sortKey, title: formatGroupTitle(fromTimelinePlainDate(localDay)), assets: [] };
      groups.set(sortKey, group);
    }
    group.assets.push(asset);
  }

  const direction = order === AssetOrder.Asc ? 1 : -1;
  return [...groups.values()]
    .sort((a, b) => direction * (a.sortKey - b.sortKey))
    .map(({ title, assets }) => ({ title, assets }));
};

export type AssetSection = {
  title?: string;
  start: number;
  end: number;
};

export const toAssetSections = (assets: AssetResponseDto[], groups?: AssetGroup[]): AssetSection[] => {
  if (!groups) {
    return [{ start: 0, end: assets.length }];
  }

  const titleByAssetId = new Map<string, string>();
  for (const { title, assets: groupAssets } of groups) {
    for (const { id } of groupAssets) {
      titleByAssetId.set(id, title);
    }
  }

  const sections: AssetSection[] = [];
  for (const [index, { id }] of assets.entries()) {
    const title = titleByAssetId.get(id);
    const current = sections.at(-1);
    if (current && current.title === title) {
      current.end = index + 1;
    } else {
      sections.push({ title, start: index, end: index + 1 });
    }
  }
  return sections;
};

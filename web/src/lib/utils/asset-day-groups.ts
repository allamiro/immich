import { formatGroupTitle, fromISODateTimeUTCToObject, fromTimelinePlainDate } from '#lib/utils/timeline-util.ts';
import { AssetOrder, type AssetResponseDto } from '@immich/sdk';

export type AssetGroup = {
  title: string;
  assets: AssetResponseDto[];
};

type AssetDayGroup = AssetGroup & { day: string };

const toLocalDayKey = (asset: AssetResponseDto) => asset.localDateTime.slice(0, 10);

const formatLocalDayTitle = (asset: AssetResponseDto) => {
  const { year, month, day } = fromISODateTimeUTCToObject(asset.localDateTime);
  return formatGroupTitle(fromTimelinePlainDate({ year, month, day }));
};

export const groupAssetsByLocalDay = (assets: AssetResponseDto[], order: AssetOrder): AssetGroup[] => {
  const groups = new Map<string, AssetDayGroup>();

  for (const asset of assets) {
    const day = toLocalDayKey(asset);
    let group = groups.get(day);
    if (!group) {
      group = { day, title: formatLocalDayTitle(asset), assets: [] };
      groups.set(day, group);
    }
    group.assets.push(asset);
  }

  const direction = order === AssetOrder.Asc ? 1 : -1;
  return [...groups.values()]
    .sort((a, b) => direction * (a.day < b.day ? -1 : 1))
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

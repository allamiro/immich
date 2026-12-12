import { dirname, parse } from 'node:path';
import { AssetVisibility } from 'src/enum.js';
import { mimeTypes } from 'src/utils/mime-types.js';

export const RAW_JPEG_MAX_CAPTURE_TIME_DIFFERENCE_MS = 2000;

const displayExtensions = new Set(['.jpg', '.jpeg', '.jpe', '.jfif', '.heic', '.heif', '.hif']);

const pairableVisibilities = new Set<AssetVisibility>([AssetVisibility.Timeline, AssetVisibility.Archive]);

export type RawJpegCandidate = {
  id: string;
  ownerId: string;
  originalFileName: string;
  originalPath: string;
  libraryId: string | null;
  visibility: AssetVisibility;
  stackId: string | null;
  deletedAt: Date | null;
  dateTimeOriginal: Date | null;
};

export type RawJpegPair = {
  primaryAssetId: string;
  assetIds: [string, string];
};

export const isRawFile = (fileName: string) => mimeTypes.isRaw(fileName);

export const isRawJpegDisplayFile = (fileName: string) => displayExtensions.has(parse(fileName).ext.toLowerCase());

export const isRawJpegPairable = (fileName: string) => isRawFile(fileName) || isRawJpegDisplayFile(fileName);

export const getRawJpegBaseName = (fileName: string) => parse(fileName).name.toLowerCase();

const captureTimeDifference = (a: RawJpegCandidate, b: RawJpegCandidate) =>
  Math.abs(a.dateTimeOriginal!.getTime() - b.dateTimeOriginal!.getTime());

const isInSameFolder = (a: RawJpegCandidate, b: RawJpegCandidate) =>
  a.libraryId === b.libraryId && (a.libraryId === null || dirname(a.originalPath) === dirname(b.originalPath));

export const findRawJpegPair = (asset: RawJpegCandidate, candidates: RawJpegCandidate[]): RawJpegPair | undefined => {
  if (!asset.dateTimeOriginal) {
    return;
  }

  const baseName = getRawJpegBaseName(asset.originalFileName);
  const group = new Map<string, RawJpegCandidate>();
  for (const candidate of [asset, ...candidates]) {
    const belongsToGroup =
      candidate.ownerId === asset.ownerId &&
      candidate.deletedAt === null &&
      pairableVisibilities.has(candidate.visibility) &&
      candidate.dateTimeOriginal !== null &&
      getRawJpegBaseName(candidate.originalFileName) === baseName &&
      isRawJpegPairable(candidate.originalFileName) &&
      captureTimeDifference(asset, candidate) <= RAW_JPEG_MAX_CAPTURE_TIME_DIFFERENCE_MS;

    if (belongsToGroup) {
      group.set(candidate.id, candidate);
    }
  }

  const members = group.values().toArray();
  const raws = members.filter(({ originalFileName }) => isRawFile(originalFileName));
  const displays = members.filter(({ originalFileName }) => isRawJpegDisplayFile(originalFileName));
  if (raws.length !== 1 || displays.length !== 1) {
    return;
  }

  const [raw] = raws;
  const [display] = displays;
  const canStack =
    raw.stackId === null &&
    display.stackId === null &&
    raw.visibility === display.visibility &&
    isInSameFolder(raw, display) &&
    captureTimeDifference(raw, display) <= RAW_JPEG_MAX_CAPTURE_TIME_DIFFERENCE_MS;

  if (!canStack) {
    return;
  }

  return { primaryAssetId: display.id, assetIds: [display.id, raw.id] };
};

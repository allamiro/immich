import { dirname, parse } from 'node:path';
import { AssetVisibility } from 'src/enum.js';
import { mimeTypes } from 'src/utils/mime-types.js';

export const RAW_JPEG_MAX_CAPTURE_TIME_DIFFERENCE_MS = 2000;

export const RAW_JPEG_MAX_TIME_ZONE_DIFFERENCE_MS = 26 * 60 * 60 * 1000;

const notCameraRawExtensions = new Set(['.psd', '.cin']);

export const rawJpegRawExtensions = Object.keys(mimeTypes.raw).filter(
  (extension) => !notCameraRawExtensions.has(extension),
);

const rawExtensions = new Set(rawJpegRawExtensions);

const displayExtensions = new Set(['.jpg', '.jpeg', '.jpe', '.jfif', '.heic', '.heif', '.hif']);

export const rawJpegPairableVisibilities = [AssetVisibility.Timeline, AssetVisibility.Archive];

const pairableVisibilities = new Set<AssetVisibility>(rawJpegPairableVisibilities);

export type RawJpegCandidate = {
  id: string;
  ownerId: string;
  originalFileName: string;
  originalPath: string;
  libraryId: string | null;
  visibility: AssetVisibility;
  stackId: string | null;
  deletedAt: Date | null;
  localDateTime: Date;
  dateTimeOriginal: Date | null;
  make: string | null;
  model: string | null;
};

export type RawJpegPair = {
  primaryAssetId: string;
  assetIds: [string, string];
};

const getExtension = (fileName: string) => parse(fileName.normalize('NFC')).ext.toLowerCase();

export const isRawFile = (fileName: string) => rawExtensions.has(getExtension(fileName));

export const isRawJpegDisplayFile = (fileName: string) => displayExtensions.has(getExtension(fileName));

export const isRawJpegPairable = (fileName: string) => isRawFile(fileName) || isRawJpegDisplayFile(fileName);

export const getRawJpegBaseName = (fileName: string) => parse(fileName.normalize('NFC')).name.toLowerCase();

const captureTimeDifference = (a: RawJpegCandidate, b: RawJpegCandidate) =>
  Math.abs(a.localDateTime.getTime() - b.localDateTime.getTime());

const isInSameFolder = (a: RawJpegCandidate, b: RawJpegCandidate) =>
  a.libraryId === b.libraryId && (a.libraryId === null || dirname(a.originalPath) === dirname(b.originalPath));

const normalizeCameraValue = (value: string | null) => value?.trim().toLowerCase() || null;

const isSameCameraValue = (a: string | null, b: string | null) => {
  const left = normalizeCameraValue(a);
  const right = normalizeCameraValue(b);
  return left === null || right === null || left === right;
};

const isSameCamera = (a: RawJpegCandidate, b: RawJpegCandidate) =>
  isSameCameraValue(a.make, b.make) && isSameCameraValue(a.model, b.model);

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
      isInSameFolder(asset, candidate) &&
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
    isSameCamera(raw, display) &&
    captureTimeDifference(raw, display) <= RAW_JPEG_MAX_CAPTURE_TIME_DIFFERENCE_MS;

  if (!canStack) {
    return;
  }

  return { primaryAssetId: display.id, assetIds: [display.id, raw.id] };
};

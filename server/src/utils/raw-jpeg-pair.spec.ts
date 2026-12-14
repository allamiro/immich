import { AssetVisibility } from 'src/enum.js';
import {
  RawJpegCandidate,
  findRawJpegPair,
  getRawJpegBaseName,
  isRawFile,
  isRawJpegDisplayFile,
} from 'src/utils/raw-jpeg-pair.js';
import { newUuid } from 'test/small.factory.js';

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

const secondsLater = (seconds: number) => new Date(capturedAt.getTime() + seconds * 1000);

describe('raw jpeg pair', () => {
  describe('file kinds', () => {
    it.each(['a.CR3', 'a.cr2', 'a.NEF', 'a.arw', 'a.dng', 'a.RAF', 'a.orf', 'a.rw2'])('treats %s as RAW', (name) => {
      expect(isRawFile(name)).toBe(true);
      expect(isRawJpegDisplayFile(name)).toBe(false);
    });

    it.each(['a.jpg', 'a.JPG', 'a.jpeg', 'a.jpe', 'a.jfif', 'a.heic', 'a.HEIF', 'a.hif'])(
      'treats %s as the displayable file',
      (name) => {
        expect(isRawJpegDisplayFile(name)).toBe(true);
        expect(isRawFile(name)).toBe(false);
      },
    );

    it.each(['a.png', 'a.tif', 'a.webp', 'a.mp4', 'a.mov', 'a.xmp', 'a.psd', 'a.PSD', 'a.cin', 'a'])(
      'ignores %s',
      (name) => {
        expect(isRawFile(name)).toBe(false);
        expect(isRawJpegDisplayFile(name)).toBe(false);
      },
    );

    it('compares names without the last extension and case', () => {
      expect(getRawJpegBaseName('IMG_0001.CR3')).toBe('img_0001');
      expect(getRawJpegBaseName('img_0001.jpg')).toBe('img_0001');
      expect(getRawJpegBaseName('trip.day1.JPG')).toBe('trip.day1');
    });

    it('compares names in the same Unicode normal form', () => {
      expect(getRawJpegBaseName('Cafe\u{301}.CR3')).toBe(getRawJpegBaseName('Caf\u{E9}.jpg'));
    });
  });

  describe('findRawJpegPair', () => {
    it('pairs a RAW and a JPEG with the same name and capture time, with the JPEG as primary', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [raw, jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
      expect(findRawJpegPair(jpeg, [raw, jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('matches the base name case-insensitively', () => {
      const raw = candidate('img_0001.nef');
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('pairs a HEIC with a DNG', () => {
      const dng = candidate('IMG_0002.DNG');
      const heic = candidate('IMG_0002.HEIC');

      expect(findRawJpegPair(heic, [dng])).toEqual({ primaryAssetId: heic.id, assetIds: [heic.id, dng.id] });
    });

    it('pairs capture times up to two seconds apart', () => {
      const raw = candidate('DSC_0003.ARW');
      const jpeg = candidate('DSC_0003.JPG', { localDateTime: secondsLater(2) });

      expect(findRawJpegPair(raw, [jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('does not pair capture times more than two seconds apart', () => {
      const raw = candidate('DSC_0003.ARW');
      const jpeg = candidate('DSC_0003.JPG', { localDateTime: new Date(capturedAt.getTime() + 2001) });

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
    });

    it('does not pair the same name taken at a different time', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG', { localDateTime: new Date('2027-01-01T10:00:00.000Z') });

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
    });

    it('does not pair the same capture time with a different name', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0002.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
    });

    it('does not pair without a capture time', () => {
      const raw = candidate('IMG_0001.CR3', { dateTimeOriginal: null });
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
    });

    it('does not pair two RAW files or two JPEG files', () => {
      expect(findRawJpegPair(candidate('IMG_0001.CR3'), [candidate('IMG_0001.DNG')])).toBeUndefined();
      expect(findRawJpegPair(candidate('IMG_0001.JPG'), [candidate('IMG_0001.HEIC')])).toBeUndefined();
    });

    it('does not pair a RAW with a file type that is not JPEG or HEIC', () => {
      expect(findRawJpegPair(candidate('IMG_0001.CR3'), [candidate('IMG_0001.PNG')])).toBeUndefined();
      expect(findRawJpegPair(candidate('IMG_0001.CR3'), [candidate('IMG_0001.MOV')])).toBeUndefined();
    });

    it('does not pair when either asset is already in a stack', () => {
      const stackId = newUuid();
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [{ ...jpeg, stackId }])).toBeUndefined();
      expect(findRawJpegPair({ ...raw, stackId }, [jpeg])).toBeUndefined();
    });

    it('does not pair a trashed asset', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG', { deletedAt: new Date() });

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
    });

    it('does not pair an asset in the locked folder', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG', { visibility: AssetVisibility.Locked });

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
    });

    it('does not pair a hidden asset', () => {
      const raw = candidate('IMG_0001.CR3', { visibility: AssetVisibility.Hidden });
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
    });

    it('does not pair an archived asset with one in the timeline', () => {
      const raw = candidate('IMG_0001.CR3', { visibility: AssetVisibility.Archive });
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
    });

    it('pairs two archived assets', () => {
      const raw = candidate('IMG_0001.CR3', { visibility: AssetVisibility.Archive });
      const jpeg = candidate('IMG_0001.JPG', { visibility: AssetVisibility.Archive });

      expect(findRawJpegPair(jpeg, [raw])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('does not pair assets of another owner', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG', { ownerId: newUuid() });

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
    });

    it('does nothing when more than one JPEG or HEIC shares the name and time', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG');
      const heic = candidate('IMG_0001.HEIC');

      expect(findRawJpegPair(raw, [jpeg, heic])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [raw, heic])).toBeUndefined();
      expect(findRawJpegPair(heic, [raw, jpeg])).toBeUndefined();
    });

    it('does nothing when more than one RAW shares the name and time', () => {
      const cr3 = candidate('IMG_0001.CR3');
      const dng = candidate('IMG_0001.DNG');
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(jpeg, [cr3, dng])).toBeUndefined();
    });

    it('does nothing when the third file with the name is already stacked', () => {
      const stackId = newUuid();
      const raw = candidate('IMG_0001.CR3', { stackId });
      const jpeg = candidate('IMG_0001.JPG', { stackId });
      const heic = candidate('IMG_0001.HEIC');

      expect(findRawJpegPair(heic, [raw, jpeg])).toBeUndefined();
    });

    it('ignores files with the same name taken at another time', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG');
      const olderJpeg = candidate('IMG_0001.JPG', { localDateTime: new Date('2020-01-01T00:00:00.000Z') });

      expect(findRawJpegPair(raw, [jpeg, olderJpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('ignores other file types with the same name', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG');
      const video = candidate('IMG_0001.MOV');

      expect(findRawJpegPair(raw, [jpeg, video])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('never pairs external library files', () => {
      const libraryId = newUuid();
      const raw = candidate('IMG_0001.CR3', { libraryId });
      const jpeg = candidate('IMG_0001.JPG', { libraryId });
      const uploadedJpeg = candidate('IMG_0002.JPG');
      const libraryRaw = candidate('IMG_0002.CR3', { libraryId });

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [raw])).toBeUndefined();
      expect(findRawJpegPair(uploadedJpeg, [libraryRaw])).toBeUndefined();
      expect(findRawJpegPair(libraryRaw, [uploadedJpeg])).toBeUndefined();
    });

    it('does nothing when the JPEG also matches a second RAW within two seconds of it', () => {
      const rawA = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG', { localDateTime: secondsLater(1.5) });
      const rawB = candidate('IMG_0001.CR3', { localDateTime: secondsLater(3) });

      expect(findRawJpegPair(rawA, [jpeg, rawB])).toBeUndefined();
      expect(findRawJpegPair(jpeg, [rawA, rawB])).toBeUndefined();
      expect(findRawJpegPair(rawB, [rawA, jpeg])).toBeUndefined();
    });

    it('does nothing when the RAW also matches a second JPEG within two seconds of it', () => {
      const jpegA = candidate('IMG_0001.JPG');
      const raw = candidate('IMG_0001.CR3', { localDateTime: secondsLater(1.5) });
      const heicB = candidate('IMG_0001.HEIC', { localDateTime: secondsLater(3) });

      expect(findRawJpegPair(jpegA, [raw, heicB])).toBeUndefined();
      expect(findRawJpegPair(raw, [jpegA, heicB])).toBeUndefined();
      expect(findRawJpegPair(heicB, [jpegA, raw])).toBeUndefined();
    });

    it('pairs when the other file with the name is more than two seconds from both', () => {
      const raw = candidate('IMG_0001.CR3');
      const jpeg = candidate('IMG_0001.JPG', { localDateTime: secondsLater(1) });
      const laterRaw = candidate('IMG_0001.CR3', { localDateTime: secondsLater(3.5) });

      expect(findRawJpegPair(raw, [jpeg, laterRaw])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
      expect(findRawJpegPair(jpeg, [raw, laterRaw])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('does not pair a Photoshop file with a JPEG', () => {
      expect(findRawJpegPair(candidate('IMG_0001.psd'), [candidate('IMG_0001.jpg')])).toBeUndefined();
    });

    it('pairs files whose names differ only in Unicode normal form', () => {
      const raw = candidate('Cafe\u{301}.CR3');
      const jpeg = candidate('Caf\u{E9}.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('compares the local capture time, so a file without a time zone still pairs', () => {
      const raw = candidate('IMG_0001.CR3', { dateTimeOriginal: new Date('2026-05-01T08:00:00.000Z') });
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('does not pair the same instant with local times more than two seconds apart', () => {
      const raw = candidate('IMG_0001.CR3', { localDateTime: new Date('2026-05-01T12:00:00.000Z') });
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toBeUndefined();
    });

    it('pairs files from the same camera', () => {
      const raw = candidate('IMG_0001.CR3', { make: 'Canon', model: 'Canon EOS R6' });
      const jpeg = candidate('IMG_0001.JPG', { make: 'CANON ', model: 'canon eos r6' });

      expect(findRawJpegPair(raw, [jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('pairs files when only one of them has the camera', () => {
      const raw = candidate('IMG_0001.CR3', { make: 'Canon', model: 'Canon EOS R6' });
      const jpeg = candidate('IMG_0001.JPG');

      expect(findRawJpegPair(raw, [jpeg])).toEqual({ primaryAssetId: jpeg.id, assetIds: [jpeg.id, raw.id] });
    });

    it('does not pair files from different cameras', () => {
      const raw = candidate('IMG_0001.CR3', { make: 'Canon', model: 'Canon EOS R6' });

      expect(
        findRawJpegPair(raw, [candidate('IMG_0001.JPG', { make: 'Apple', model: 'Canon EOS R6' })]),
      ).toBeUndefined();
      expect(
        findRawJpegPair(raw, [candidate('IMG_0001.JPG', { make: 'Canon', model: 'Canon EOS R5' })]),
      ).toBeUndefined();
    });
  });
});

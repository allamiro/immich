import { Kysely } from 'kysely';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { StorageCore } from 'src/cores/storage.core.js';
import { defaults } from 'src/dtos/config.dto.js';
import { AssetFileType, AssetPathType, AssetVisibility, JobStatus } from 'src/enum.js';
import { AssetJobRepository } from 'src/repositories/asset-job.repository.js';
import { AssetRepository } from 'src/repositories/asset.repository.js';
import { ConfigRepository } from 'src/repositories/config.repository.js';
import { CryptoRepository } from 'src/repositories/crypto.repository.js';
import { DatabaseRepository } from 'src/repositories/database.repository.js';
import { JobRepository } from 'src/repositories/job.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { MoveRepository } from 'src/repositories/move.repository.js';
import { StorageRepository } from 'src/repositories/storage.repository.js';
import { SystemMetadataRepository } from 'src/repositories/system-metadata.repository.js';
import { UserRepository } from 'src/repositories/user.repository.js';
import { DB } from 'src/schema/index.js';
import { StorageTemplateService } from 'src/services/storage-template.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { mockEnvData } from 'test/repositories/config.repository.mock.js';
import { getKyselyDB } from 'test/utils.js';

let database: Kysely<DB>;
let mediaLocation: string;

const config = { ...defaults, storageTemplate: { ...defaults.storageTemplate, enabled: true } };

const setup = async () => {
  StorageCore.reset();
  const { sut, ctx } = newMediumService(StorageTemplateService, {
    database,
    real: [
      AssetRepository,
      AssetJobRepository,
      CryptoRepository,
      DatabaseRepository,
      MoveRepository,
      StorageRepository,
      SystemMetadataRepository,
      UserRepository,
    ],
    mock: [ConfigRepository, JobRepository, LoggingRepository],
  });

  ctx.getMock(ConfigRepository).getEnv.mockReturnValue(mockEnvData({}));
  await ctx.updateConfig(config);
  sut.onConfigInit({ newConfig: config });

  return { sut, ctx };
};

const writeFileAt = async (path: string, content: Buffer) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
};

type Context = Awaited<ReturnType<typeof setup>>['ctx'];

const newStoredAsset = async (
  ctx: Context,
  {
    ownerId,
    path,
    content,
    fileCreatedAt,
    sidecar,
    isMissing,
  }: { ownerId: string; path: string; content: string; fileCreatedAt: string; sidecar?: string; isMissing?: boolean },
) => {
  const { asset } = await ctx.newAsset({
    ownerId,
    originalPath: path,
    originalFileName: basename(path),
    checksum: createHash('sha1').update(content).digest(),
    fileCreatedAt: new Date(fileCreatedAt),
  });
  await ctx.newExif({ assetId: asset.id, fileSizeInByte: Buffer.byteLength(content) });
  if (!isMissing) {
    await writeFileAt(path, Buffer.from(content));
  }
  if (sidecar) {
    await writeFileAt(`${path}.xmp`, Buffer.from(sidecar));
    await ctx.newAssetFile({ assetId: asset.id, type: AssetFileType.Sidecar, path: `${path}.xmp` });
  }
  return { id: asset.id, content };
};

const getOriginalPath = async (id: string) => {
  const { originalPath } = await database
    .selectFrom('asset')
    .select('originalPath')
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return originalPath;
};

const getOriginalPaths = (ids: string[]) => Array.fromAsync(ids, (id) => getOriginalPath(id));

const getSidecarPath = async (id: string) => {
  const { path } = await database
    .selectFrom('asset_file')
    .select('path')
    .where('assetId', '=', id)
    .where('type', '=', AssetFileType.Sidecar)
    .executeTakeFirstOrThrow();
  return path;
};

const readStored = async (path: string) => (existsSync(path) ? await readFile(path, 'utf8') : 'missing');

const listFiles = async (folder: string) => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();
};

const useTemplate = async ({ sut, ctx }: Awaited<ReturnType<typeof setup>>, template: string) => {
  const newConfig = { ...config, storageTemplate: { ...config.storageTemplate, template } };
  await ctx.updateConfig(newConfig);
  sut.onConfigInit({ newConfig });
};

const getMoves = (entityId: string) =>
  database.selectFrom('move_history').selectAll().where('entityId', '=', entityId).execute();

beforeAll(async () => {
  database = await getKyselyDB();
  mediaLocation = await mkdtemp(join(tmpdir(), 'immich-storage-template-'));
  StorageCore.setMediaLocation(mediaLocation);
});

afterAll(async () => {
  await rm(mediaLocation, { recursive: true, force: true });
});

describe(StorageTemplateService.name, () => {
  describe('handleMigrationSingle', () => {
    it('should finish a move that was interrupted after the file was renamed', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const content = Buffer.from('interrupted storage template move');
      const oldPath = join(mediaLocation, 'upload', user.id, 'ab', 'cd', 'IMG_0001.jpg');
      const { asset } = await ctx.newAsset({
        ownerId: user.id,
        originalPath: oldPath,
        originalFileName: 'IMG_0001.jpg',
        checksum: createHash('sha1').update(content).digest(),
        fileCreatedAt: new Date('2022-06-19T12:00:00.000Z'),
      });
      await ctx.newExif({ assetId: asset.id, fileSizeInByte: content.length });
      const recordedNewPath = join(mediaLocation, 'library', user.id, '2022', '2022-06-19', 'IMG_0001.jpg');
      await writeFileAt(recordedNewPath, content);
      await ctx.get(MoveRepository).create({
        entityId: asset.id,
        pathType: AssetPathType.Original,
        oldPath,
        newPath: recordedNewPath,
      });

      await expect(sut.handleMigrationSingle({ id: asset.id })).resolves.toBe(JobStatus.Success);

      const { originalPath } = await ctx
        .get(AssetRepository)
        .getById(asset.id)
        .then((asset) => asset!);
      expect(originalPath).toBe(recordedNewPath.replace('.jpg', '+1.jpg'));
      await expect(readFile(originalPath)).resolves.toEqual(content);
      expect(existsSync(recordedNewPath)).toBe(false);
      await expect(getMoves(asset.id)).resolves.toEqual([]);
    });

    it('should finish a sidecar move that was interrupted after the file was renamed', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const content = Buffer.from('original');
      const sidecar = Buffer.from('<x:xmpmeta />');
      const originalPath = join(mediaLocation, 'library', user.id, '2022', '2022-06-19', 'IMG_0002.jpg');
      const oldSidecarPath = join(mediaLocation, 'upload', user.id, 'ab', 'cd', 'IMG_0002.jpg.xmp');
      const newSidecarPath = `${originalPath}.xmp`;
      const { asset } = await ctx.newAsset({
        ownerId: user.id,
        originalPath,
        originalFileName: 'IMG_0002.jpg',
        checksum: createHash('sha1').update(content).digest(),
        fileCreatedAt: new Date('2022-06-19T12:00:00.000Z'),
      });
      await ctx.newExif({ assetId: asset.id, fileSizeInByte: content.length });
      await ctx.newAssetFile({ assetId: asset.id, type: AssetFileType.Sidecar, path: oldSidecarPath });
      await writeFileAt(originalPath, content);
      await writeFileAt(newSidecarPath, sidecar);
      await ctx.get(MoveRepository).create({
        entityId: asset.id,
        pathType: AssetFileType.Sidecar,
        oldPath: oldSidecarPath,
        newPath: newSidecarPath,
      });

      await expect(sut.handleMigrationSingle({ id: asset.id })).resolves.toBe(JobStatus.Success);

      const files = await database
        .selectFrom('asset_file')
        .select('path')
        .where('assetId', '=', asset.id)
        .where('type', '=', AssetFileType.Sidecar)
        .execute();
      expect(files).toEqual([{ path: newSidecarPath }]);
      await expect(readFile(newSidecarPath)).resolves.toEqual(sidecar);
      await expect(getMoves(asset.id)).resolves.toEqual([]);
    });

    it('should not finish a move when the file is at neither path', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const oldPath = join(mediaLocation, 'upload', user.id, 'ab', 'cd', 'IMG_0003.jpg');
      const { asset } = await ctx.newAsset({
        ownerId: user.id,
        originalPath: oldPath,
        originalFileName: 'IMG_0003.jpg',
        fileCreatedAt: new Date('2022-06-19T12:00:00.000Z'),
      });
      await ctx.newExif({ assetId: asset.id, fileSizeInByte: 10 });
      const recordedNewPath = join(mediaLocation, 'library', user.id, '2022', '2022-06-19', 'IMG_0003.jpg');
      await ctx.get(MoveRepository).create({
        entityId: asset.id,
        pathType: AssetPathType.Original,
        oldPath,
        newPath: recordedNewPath,
      });

      await expect(sut.handleMigrationSingle({ id: asset.id })).resolves.toBe(JobStatus.Success);

      const { originalPath } = await ctx
        .get(AssetRepository)
        .getById(asset.id)
        .then((asset) => asset!);
      expect(originalPath).toBe(oldPath);
      await expect(getMoves(asset.id)).resolves.toEqual([
        expect.objectContaining({ oldPath, newPath: recordedNewPath }),
      ]);
    });
  });

  describe('handleMigration', () => {
    it('should keep every file with its own asset when two migrations overlap', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const library = join(mediaLocation, 'library', user.id);
      const numbers = Array.from({ length: 10 }, (_, index) => index + 1);
      const moved = [];
      for (const number of numbers) {
        moved.push(
          await newStoredAsset(ctx, {
            ownerId: user.id,
            path: join(library, '2023', '2023-09-09', `IMG_${number}.mov`),
            content: `moved to the day before ${number}`,
            fileCreatedAt: '2023-09-08T12:00:00.000Z',
          }),
        );
      }

      await Promise.all([sut.handleMigration(), sut.handleMigration()]);

      const later = [];
      for (const number of numbers) {
        later.push(
          await newStoredAsset(ctx, {
            ownerId: user.id,
            path: join(mediaLocation, 'upload', user.id, `IMG_${number}.mov`),
            content: `taken on the later day ${number}`,
            fileCreatedAt: '2023-09-09T12:00:00.000Z',
          }),
        );
      }
      await sut.handleMigration();
      await useTemplate({ sut, ctx }, '{{y}}/{{MM}}/{{dd}}/{{filename}}');
      await sut.handleMigration();

      const assets = [...moved, ...later];
      const paths = await getOriginalPaths(assets.map(({ id }) => id));
      const stored = await Promise.all(paths.map((path) => readStored(path)));
      expect(stored).toEqual(assets.map(({ content }) => content));
      expect(paths.toSorted()).toEqual(
        numbers
          .flatMap((number) => ['08', '09'].map((day) => join(library, '2023', '09', day, `IMG_${number}.mov`)))
          .toSorted(),
      );
      await expect(listFiles(library)).resolves.toEqual(paths.toSorted());
    });

    it('should not take the file of another asset that is stored at the same path', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const path = join(mediaLocation, 'library', user.id, '2023', '2023-09-09', 'IMG_0001.jpg');
      const lost = await newStoredAsset(ctx, {
        ownerId: user.id,
        path,
        content: 'lost file',
        fileCreatedAt: '2023-09-09T12:00:00.000Z',
        isMissing: true,
      });
      const present = await newStoredAsset(ctx, {
        ownerId: user.id,
        path,
        content: 'real file',
        fileCreatedAt: '2023-09-09T12:00:00.000Z',
      });

      await useTemplate({ sut, ctx }, '{{y}}/{{MM}}/{{filename}}');
      await sut.handleMigrationSingle({ id: lost.id });
      await sut.handleMigrationSingle({ id: present.id });

      const newPath = join(mediaLocation, 'library', user.id, '2023', '09', 'IMG_0001.jpg');
      await expect(getOriginalPath(lost.id)).resolves.toBe(path);
      await expect(getOriginalPath(present.id)).resolves.toBe(newPath);
      await expect(readStored(newPath)).resolves.toBe('real file');
    });

    it('should ignore a stale move whose old path now holds the file of another asset', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const library = join(mediaLocation, 'library', user.id);
      const stalePath = join(library, '2023', '2023-09-09', 'IMG_0004.jpg');
      const moved = await newStoredAsset(ctx, {
        ownerId: user.id,
        path: join(library, '2023', '2023-09-08', 'IMG_0004.jpg'),
        content: 'first',
        fileCreatedAt: '2023-09-08T12:00:00.000Z',
      });
      const other = await newStoredAsset(ctx, {
        ownerId: user.id,
        path: stalePath,
        content: 'other',
        fileCreatedAt: '2023-09-09T12:00:00.000Z',
      });
      await ctx.get(MoveRepository).create({
        entityId: moved.id,
        pathType: AssetPathType.Original,
        oldPath: stalePath,
        newPath: join(library, '2023', '2023-09-08', 'IMG_0004+1.jpg'),
      });

      await useTemplate({ sut, ctx }, '{{y}}/{{MM}}/{{dd}}/{{filename}}');
      await sut.handleMigrationSingle({ id: moved.id });
      await sut.handleMigrationSingle({ id: other.id });

      const paths = await getOriginalPaths([moved.id, other.id]);
      expect(paths).toEqual(['08', '09'].map((day) => join(library, '2023', '09', day, 'IMG_0004.jpg')));
      await expect(Promise.all(paths.map((path) => readStored(path)))).resolves.toEqual(['first', 'other']);
      await expect(getMoves(moved.id)).resolves.toEqual([]);
    });

    it('should keep the sidecar next to an original that could not be moved', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const path = join(mediaLocation, 'upload', user.id, 'aa', 'IMG_0002.jpg');
      const lost = await newStoredAsset(ctx, {
        ownerId: user.id,
        path,
        content: 'lost file',
        fileCreatedAt: '2023-09-09T12:00:00.000Z',
        sidecar: 'sidecar of the lost file',
        isMissing: true,
      });

      await sut.handleMigrationSingle({ id: lost.id });

      await expect(getOriginalPath(lost.id)).resolves.toBe(path);
      await expect(getSidecarPath(lost.id)).resolves.toBe(`${path}.xmp`);
      await expect(readStored(`${path}.xmp`)).resolves.toBe('sidecar of the lost file');
    });

    it('should not start a second move for a motion video that is also listed on its own', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const ids = [];
      for (let number = 1; number <= 10; number++) {
        const [still, video] = await Promise.all(
          ['heic', 'mov'].map((extension) =>
            newStoredAsset(ctx, {
              ownerId: user.id,
              path: join(mediaLocation, 'upload', user.id, String(number), `IMG_${number}.${extension}`),
              content: `${extension} ${number}`,
              fileCreatedAt: '2023-09-08T12:00:00.000Z',
            }),
          ),
        );
        const assets = ctx.get(AssetRepository);
        await assets.update({ id: still.id, livePhotoVideoId: video.id });
        await assets.update({ id: video.id, visibility: AssetVisibility.Archive });
        ids.push(still.id, video.id);
      }

      await sut.handleMigration();

      const paths = await getOriginalPaths(ids);
      await expect(listFiles(join(mediaLocation, 'library', user.id))).resolves.toEqual(paths.toSorted());
      for (const id of ids) {
        await expect(getMoves(id)).resolves.toEqual([]);
      }
    });

    it('should not leave a copy behind on every run when the copied file cannot be finished', async () => {
      const { sut, ctx } = await setup();
      const { user } = await ctx.newUser();
      const path = join(mediaLocation, 'upload', user.id, 'cc', 'IMG_0003.jpg');
      const asset = await newStoredAsset(ctx, {
        ownerId: user.id,
        path,
        content: 'copied file',
        fileCreatedAt: '2023-09-09T12:00:00.000Z',
      });
      const storage = ctx.get(StorageRepository);
      vi.spyOn(storage, 'rename').mockRejectedValue(Object.assign(new Error('cross-device'), { code: 'EXDEV' }));
      vi.spyOn(storage, 'utimes').mockRejectedValue(Object.assign(new Error('not permitted'), { code: 'EPERM' }));

      await sut.handleMigrationSingle({ id: asset.id });
      await sut.handleMigrationSingle({ id: asset.id });
      await sut.handleMigrationSingle({ id: asset.id });

      const originalPath = await getOriginalPath(asset.id);
      await expect(readStored(originalPath)).resolves.toBe('copied file');
      const files = [
        ...(await listFiles(join(mediaLocation, 'upload', user.id))),
        ...(await listFiles(join(mediaLocation, 'library', user.id))),
      ];
      expect(files).toEqual([originalPath]);
    });
  });
});

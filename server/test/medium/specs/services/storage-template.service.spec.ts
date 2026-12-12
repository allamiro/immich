import { Kysely } from 'kysely';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { StorageCore } from 'src/cores/storage.core.js';
import { defaults } from 'src/dtos/config.dto.js';
import { AssetFileType, AssetPathType, JobStatus } from 'src/enum.js';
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
});

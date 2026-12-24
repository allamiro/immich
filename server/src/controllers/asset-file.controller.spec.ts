import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { AssetFilesController } from 'src/controllers/asset-file.controller.js';
import { CacheControl } from 'src/enum.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { AssetFileService } from 'src/services/asset-file.service.js';
import { factory } from 'test/small.factory.js';
import { ControllerContext, automock, controllerSetup, mockBaseService } from 'test/utils.js';

describe(AssetFilesController.name, () => {
  let ctx: ControllerContext;
  let directory: string;
  const service = mockBaseService(AssetFileService);

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), 'immich-asset-file-'));
    ctx = await controllerSetup(AssetFilesController, [
      { provide: AssetFileService, useValue: service },
      { provide: LoggingRepository, useValue: automock(LoggingRepository, { strict: false }) },
    ]);
    return async () => {
      await ctx.close();
      await rm(directory, { recursive: true, force: true });
    };
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('GET /asset-files/:id/download', () => {
    it('should send the file with its own content security policy', async () => {
      const path = join(directory, 'sidecar.xmp');
      await writeFile(path, 'content');
      service.download.mockResolvedValue({
        path,
        contentType: 'application/xml',
        cacheControl: CacheControl.PrivateWithCache,
      });

      const { status, headers } = await request(ctx.getHttpServer()).get(`/asset-files/${factory.uuid()}/download`);

      expect(status).toBe(200);
      expect(headers['content-type']).toContain('application/xml');
      expect(headers['content-security-policy']).toBe(
        "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none';sandbox",
      );
    });
  });
});

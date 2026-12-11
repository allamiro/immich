import request from 'supertest';
import { AlbumMoveController } from 'src/controllers/album-move.controller.js';
import { AlbumMoveService } from 'src/services/album-move.service.js';
import { factory } from 'test/small.factory.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(AlbumMoveController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(AlbumMoveService);

  beforeAll(async () => {
    ctx = await controllerSetup(AlbumMoveController, [{ provide: AlbumMoveService, useValue: service }]);
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    ctx.reset();
  });

  describe('PUT /albums/:id/assets/move', () => {
    it('should require a valid target album id', async () => {
      const { status, body } = await request(ctx.getHttpServer())
        .put(`/albums/${factory.uuid()}/assets/move`)
        .send({ targetAlbumId: 'invalid', assetIds: [factory.uuid()] });
      expect(status).toEqual(400);
      expect(body).toEqual(factory.responses.validationError([{ path: ['targetAlbumId'], message: 'Invalid UUID' }]));
    });

    it('should require valid asset ids', async () => {
      const { status, body } = await request(ctx.getHttpServer())
        .put(`/albums/${factory.uuid()}/assets/move`)
        .send({ targetAlbumId: factory.uuid(), assetIds: ['invalid'] });
      expect(status).toEqual(400);
      expect(body).toEqual(factory.responses.validationError([{ path: ['assetIds', 0], message: 'Invalid UUID' }]));
    });
  });
});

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

  describe('DELETE /albums/:id/if-empty', () => {
    it('should require a valid album id', async () => {
      const { status, body } = await request(ctx.getHttpServer()).delete('/albums/invalid/if-empty');
      expect(status).toEqual(400);
      expect(body).toEqual(factory.responses.validationError([{ path: ['id'], message: 'Invalid UUID' }]));
      expect(service.deleteIfEmpty).not.toHaveBeenCalled();
    });

    it('should respond with no content when the album is deleted', async () => {
      const id = factory.uuid();
      service.deleteIfEmpty.mockResolvedValue();
      const { status } = await request(ctx.getHttpServer()).delete(`/albums/${id}/if-empty`);
      expect(status).toEqual(204);
      expect(service.deleteIfEmpty).toHaveBeenCalledWith(undefined, id);
    });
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
      expect(body).toEqual(factory.responses.validationError([{ path: ['assetIds', '0'], message: 'Invalid UUID' }]));
    });
  });

  describe('PUT /albums/:id/assets/move-from-timeline', () => {
    it('should require a valid album id', async () => {
      const { status, body } = await request(ctx.getHttpServer())
        .put('/albums/invalid/assets/move-from-timeline')
        .send({ assetIds: [factory.uuid()] });
      expect(status).toEqual(400);
      expect(body).toEqual(factory.responses.validationError([{ path: ['id'], message: 'Invalid UUID' }]));
      expect(service.moveTimelineAssets).not.toHaveBeenCalled();
    });

    it('should require valid asset ids', async () => {
      const { status, body } = await request(ctx.getHttpServer())
        .put(`/albums/${factory.uuid()}/assets/move-from-timeline`)
        .send({ assetIds: ['invalid'] });
      expect(status).toEqual(400);
      expect(body).toEqual(factory.responses.validationError([{ path: ['assetIds', '0'], message: 'Invalid UUID' }]));
      expect(service.moveTimelineAssets).not.toHaveBeenCalled();
    });

    it('should pass the album id and asset ids to the service', async () => {
      const id = factory.uuid();
      const assetIds = [factory.uuid(), factory.uuid()];
      service.moveTimelineAssets.mockResolvedValue([]);
      const { status } = await request(ctx.getHttpServer())
        .put(`/albums/${id}/assets/move-from-timeline`)
        .send({ assetIds });
      expect(status).toEqual(200);
      expect(service.moveTimelineAssets).toHaveBeenCalledWith(undefined, id, { assetIds });
      expect(service.moveAssets).not.toHaveBeenCalled();
    });
  });
});

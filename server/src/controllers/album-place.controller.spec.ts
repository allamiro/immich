import request from 'supertest';
import { AlbumPlaceController } from 'src/controllers/album-place.controller.js';
import { AlbumController } from 'src/controllers/album.controller.js';
import { AlbumPlaceService } from 'src/services/album-place.service.js';
import { AlbumService } from 'src/services/album.service.js';
import { factory } from 'test/small.factory.js';
import { ControllerContext, controllerSetup, mockBaseService } from 'test/utils.js';

describe(AlbumPlaceController.name, () => {
  let ctx: ControllerContext;
  const service = mockBaseService(AlbumPlaceService);
  const albumService = mockBaseService(AlbumService);

  beforeAll(async () => {
    ctx = await controllerSetup(
      [AlbumController, AlbumPlaceController],
      [
        { provide: AlbumService, useValue: albumService },
        { provide: AlbumPlaceService, useValue: service },
      ],
    );
    return () => ctx.close();
  });

  beforeEach(() => {
    service.resetAllMocks();
    albumService.resetAllMocks();
    ctx.reset();
  });

  describe('GET /albums/statistics/places', () => {
    it('should be an authenticated route', async () => {
      await request(ctx.getHttpServer()).get('/albums/statistics/places');
      expect(ctx.authenticate).toHaveBeenCalled();
    });

    it('should return the places of the albums', async () => {
      const places = [
        { albumId: factory.uuid(), country: 'France', countryCount: 1 },
        { albumId: factory.uuid(), country: null, countryCount: 2 },
      ];
      service.getPlaces.mockResolvedValue(places);

      const { status, body } = await request(ctx.getHttpServer()).get('/albums/statistics/places');

      expect(status).toEqual(200);
      expect(body).toEqual(places);
      expect(service.getPlaces).toHaveBeenCalledExactlyOnceWith(undefined);
    });

    it('should not be answered by the album routes registered before it', async () => {
      service.getPlaces.mockResolvedValue([]);

      const { status } = await request(ctx.getHttpServer()).get('/albums/statistics/places');

      expect(status).toEqual(200);
      expect(albumService.get).not.toHaveBeenCalled();
      expect(albumService.getStatistics).not.toHaveBeenCalled();
      expect(albumService.getMapMarkers).not.toHaveBeenCalled();
    });

    it('should leave the album statistics route to the album controller', async () => {
      albumService.getStatistics.mockResolvedValue({ owned: 1, shared: 0, notShared: 1 });

      const { status, body } = await request(ctx.getHttpServer()).get('/albums/statistics');

      expect(status).toEqual(200);
      expect(body).toEqual({ owned: 1, shared: 0, notShared: 1 });
      expect(service.getPlaces).not.toHaveBeenCalled();
    });
  });
});

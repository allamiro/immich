import { NotFoundException } from '@nestjs/common';
import { Kysely } from 'kysely';
import { StorageCore } from 'src/cores/storage.core.js';
import { AssetType } from 'src/enum.js';
import { AccessRepository } from 'src/repositories/access.repository.js';
import { LoggingRepository } from 'src/repositories/logging.repository.js';
import { PartnerRepository } from 'src/repositories/partner.repository.js';
import { StorageRepository } from 'src/repositories/storage.repository.js';
import { VideoStreamRepository } from 'src/repositories/video-stream.repository.js';
import { WebsocketRepository } from 'src/repositories/websocket.repository.js';
import { DB } from 'src/schema/index.js';
import { HlsService } from 'src/services/hls.service.js';
import { newMediumService } from 'test/medium.factory.js';
import { factory } from 'test/small.factory.js';
import { getKyselyDB } from 'test/utils.js';

let defaultDatabase: Kysely<DB>;

const setup = () => {
  const service = newMediumService(HlsService, {
    database: defaultDatabase,
    real: [AccessRepository, PartnerRepository, VideoStreamRepository],
    mock: [LoggingRepository, StorageRepository, WebsocketRepository],
  });
  service.ctx.getMock(StorageRepository).checkFileExists.mockResolvedValue(true);
  service.ctx.getMock(WebsocketRepository).serverSend.mockReturnValue();
  return service;
};

const newSessionOfPartnerVideo = async (ctx: ReturnType<typeof setup>['ctx']) => {
  const { user: partner } = await ctx.newUser();
  const { user } = await ctx.newUser();
  const { asset: partnerVideo } = await ctx.newAsset({ ownerId: partner.id, type: AssetType.Video });
  const { asset: ownVideo } = await ctx.newAsset({ ownerId: user.id, type: AssetType.Video });
  const { id: sessionId } = await ctx.get(VideoStreamRepository).createSession({
    id: factory.uuid(),
    assetId: partnerVideo.id,
    expiresAt: new Date(Date.now() + 60_000),
  });
  return { auth: factory.auth({ user }), partner, user, partnerVideo, ownVideo, sessionId };
};

beforeAll(async () => {
  defaultDatabase = await getKyselyDB();
  StorageCore.setMediaLocation('/data');
});

describe(HlsService.name, () => {
  describe('getSegment', () => {
    it('serves a segment of a session for the asset it belongs to', async () => {
      const { sut, ctx } = setup();
      const { auth, partner, user, partnerVideo, sessionId } = await newSessionOfPartnerVideo(ctx);
      await ctx.newPartner({ sharedById: partner.id, sharedWithId: user.id });

      await expect(sut.getSegment(auth, partnerVideo.id, sessionId, 0, 'seg_0.m4s')).resolves.toBeDefined();
    });

    it('refuses a segment of another asset session requested through an asset the user owns', async () => {
      const { sut, ctx } = setup();
      const { auth, ownVideo, sessionId } = await newSessionOfPartnerVideo(ctx);

      await expect(sut.getSegment(auth, ownVideo.id, sessionId, 0, 'seg_0.m4s')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ctx.getMock(StorageRepository).checkFileExists).not.toHaveBeenCalled();
      expect(ctx.getMock(WebsocketRepository).serverSend).not.toHaveBeenCalled();
    });
  });

  describe('endSession', () => {
    it('refuses to end another asset session through an asset the user owns', async () => {
      const { sut, ctx } = setup();
      const { auth, ownVideo, sessionId } = await newSessionOfPartnerVideo(ctx);

      await expect(sut.endSession(auth, ownVideo.id, sessionId)).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.getMock(WebsocketRepository).serverSend).not.toHaveBeenCalled();
    });

    it('ends a session through the asset it belongs to', async () => {
      const { sut, ctx } = setup();
      const { partner, partnerVideo, sessionId } = await newSessionOfPartnerVideo(ctx);

      await sut.endSession(factory.auth({ user: partner }), partnerVideo.id, sessionId);

      expect(ctx.getMock(WebsocketRepository).serverSend).toHaveBeenCalledWith('HlsSessionEnd', { sessionId });
    });
  });
});

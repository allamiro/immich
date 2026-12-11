import {
  addAssetsToAlbum,
  AlbumUserRole,
  AssetVisibility,
  getAlbumInfo,
  getAllAlbums,
  LoginResponseDto,
  Permission,
  searchAssets,
  setupPinCode,
  SharedLinkType,
  unlockAuthSession,
} from '@immich/sdk';
import { createUserDto } from 'src/fixtures.js';
import { errorDto } from 'src/responses.js';
import { app, asBearerAuth, utils } from 'src/utils.js';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

const getAlbumIdsForAsset = async (accessToken: string, assetId: string) => {
  const albums = await getAllAlbums({ assetId }, { headers: asBearerAuth(accessToken) });
  return new Set(albums.map(({ id }) => id));
};

const findInBothAlbums = async (accessToken: string, sourceId: string, targetId: string, assetIds: string[]) => {
  const { assets } = await searchAssets(
    {
      metadataSearchDto: {
        filter: { albumIds: { all: [sourceId, targetId] }, or: assetIds.map((id) => ({ id: { eq: id } })) },
        size: 1000,
      },
    },
    { headers: asBearerAuth(accessToken) },
  );
  return new Set(assets.items.map(({ id }) => id));
};

describe('/albums', () => {
  let admin: LoginResponseDto;
  let user1: LoginResponseDto;
  let user2: LoginResponseDto;
  let lockingUser: LoginResponseDto;

  beforeAll(async () => {
    await utils.resetDatabase();

    admin = await utils.adminSetup();

    [user1, user2, lockingUser] = await Promise.all([
      utils.userSetup(admin.accessToken, createUserDto.user1),
      utils.userSetup(admin.accessToken, createUserDto.user2),
      utils.userSetup(admin.accessToken, createUserDto.user3),
    ]);

    const headers = asBearerAuth(lockingUser.accessToken);
    await setupPinCode({ pinCodeSetupDto: { pinCode: '123456' } }, { headers });
    await unlockAuthSession({ sessionUnlockDto: { pinCode: '123456' } }, { headers });
  });

  describe('PUT /albums/:id/assets/move', () => {
    it('should require authentication', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
      ]);

      const { status } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(401);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([source.id]));
    });

    it('should move own assets between own albums', async () => {
      const [asset1, asset2] = await Promise.all([
        utils.createAsset(user1.accessToken),
        utils.createAsset(user1.accessToken),
      ]);
      const [source, target, other] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset1.id, asset2.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
        utils.createAlbum(user1.accessToken, { albumName: 'other', assetIds: [asset1.id] }),
      ]);
      const otherBefore = await getAlbumInfo({ id: other.id }, { headers: asBearerAuth(user1.accessToken) });

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset1.id, asset2.id] });

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: asset1.id, success: true }),
        expect.objectContaining({ id: asset2.id, success: true }),
      ]);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset1.id)).toEqual(new Set([target.id, other.id]));
      expect(await getAlbumIdsForAsset(user1.accessToken, asset2.id)).toEqual(new Set([target.id]));

      for (const asset of [asset1, asset2]) {
        const { status: assetStatus, body: assetBody } = await request(app)
          .get(`/assets/${asset.id}`)
          .set('Authorization', `Bearer ${user1.accessToken}`);
        expect(assetStatus).toBe(200);
        expect(assetBody).toEqual(expect.objectContaining({ id: asset.id, isTrashed: false }));
      }

      const { body: otherBody } = await request(app)
        .get(`/albums/${other.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(otherBody).toEqual(expect.objectContaining({ assetCount: 1, updatedAt: otherBefore.updatedAt }));
    });

    it('should remove an asset that is already in the target from the source', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target', assetIds: [asset.id] }),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([target.id]));

      const { body: targetBody } = await request(app)
        .get(`/albums/${target.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(targetBody).toEqual(expect.objectContaining({ assetCount: 1 }));
    });

    it('should return not_found for an asset that is not in the source', async () => {
      const [inSource, notInSource] = await Promise.all([
        utils.createAsset(user1.accessToken),
        utils.createAsset(user1.accessToken),
      ]);
      const [source, target, other] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [inSource.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
        utils.createAlbum(user1.accessToken, { albumName: 'other', assetIds: [notInSource.id] }),
      ]);
      const targetBefore = await getAlbumInfo({ id: target.id }, { headers: asBearerAuth(user1.accessToken) });

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [notInSource.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: notInSource.id, success: false, error: 'not_found' })]);
      expect(await getAlbumIdsForAsset(user1.accessToken, inSource.id)).toEqual(new Set([source.id]));
      expect(await getAlbumIdsForAsset(user1.accessToken, notInSource.id)).toEqual(new Set([other.id]));

      const { body: targetBody } = await request(app)
        .get(`/albums/${target.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(targetBody).toEqual(
        expect.objectContaining({ assetCount: 0, albumThumbnailAssetId: null, updatedAt: targetBefore.updatedAt }),
      );
    });

    it('should move duplicate assets only once', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id, asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: asset.id, success: true }),
        expect.objectContaining({ id: asset.id, success: false, error: 'not_found' }),
      ]);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([target.id]));
    });

    it('should move a foreign asset that is shared through the source album', async () => {
      const asset = await utils.createAsset(user2.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, {
          albumName: 'source',
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }],
        }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
      ]);
      await addAssetsToAlbum(
        { id: source.id, bulkIdsDto: { ids: [asset.id] } },
        { headers: asBearerAuth(user2.accessToken) },
      );

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([target.id]));
    });

    it('should move a foreign asset out of an owned album when it is already in the target', async () => {
      const asset = await utils.createAsset(user2.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, {
          albumName: 'source',
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }],
        }),
        utils.createAlbum(user1.accessToken, {
          albumName: 'target',
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }],
        }),
      ]);
      await Promise.all(
        [source, target].map(({ id }) =>
          addAssetsToAlbum({ id, bulkIdsDto: { ids: [asset.id] } }, { headers: asBearerAuth(user2.accessToken) }),
        ),
      );

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([target.id]));
    });

    it('should not move assets to the same album', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const album = await utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] });

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: album.id, assetIds: [asset.id] });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Cannot move assets to the same album'));
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([album.id]));
    });

    it('should not move assets to an album as a viewer', async () => {
      const asset = await utils.createAsset(user2.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user2.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, {
          albumName: 'target',
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Viewer }],
        }),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Not found or no albumAsset.create access'));
      expect(await getAlbumIdsForAsset(user2.accessToken, asset.id)).toEqual(new Set([source.id]));
    });

    it('should not move assets out of an album as a viewer', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, {
          albumName: 'source',
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Viewer }],
          assetIds: [asset.id],
        }),
        utils.createAlbum(user2.accessToken, { albumName: 'target' }),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Not found or no albumAsset.delete access'));
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([source.id]));
    });

    it('should not carry an asset that was locked on its own while in the source album', async () => {
      const [lockedAsset, keptAsset] = await Promise.all([
        utils.createAsset(lockingUser.accessToken),
        utils.createAsset(lockingUser.accessToken),
      ]);
      const [source, target] = await Promise.all([
        utils.createAlbum(lockingUser.accessToken, {
          albumName: 'source',
          assetIds: [lockedAsset.id, keptAsset.id],
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Viewer }],
        }),
        utils.createAlbum(lockingUser.accessToken, { albumName: 'target' }),
      ]);

      const { status: lockStatus } = await request(app)
        .put(`/assets/${lockedAsset.id}`)
        .set('Authorization', `Bearer ${lockingUser.accessToken}`)
        .send({ visibility: AssetVisibility.Locked });
      expect(lockStatus).toBe(200);

      const { status: memberStatus } = await request(app)
        .get(`/assets/${lockedAsset.id}`)
        .set('Authorization', `Bearer ${user2.accessToken}`);
      expect(memberStatus).toBe(400);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${lockingUser.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [lockedAsset.id, keptAsset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: lockedAsset.id, success: false, error: 'not_found' }),
        expect.objectContaining({ id: keptAsset.id, success: true }),
      ]);
      expect(await getAlbumIdsForAsset(lockingUser.accessToken, lockedAsset.id)).toEqual(new Set());
      expect(await getAlbumIdsForAsset(lockingUser.accessToken, keptAsset.id)).toEqual(new Set([target.id]));
    });

    it('should update asset counts, thumbnails and updatedAt', async () => {
      const [asset1, asset2, asset3] = await Promise.all([
        utils.createAsset(user1.accessToken),
        utils.createAsset(user1.accessToken),
        utils.createAsset(user1.accessToken),
      ]);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset1.id, asset2.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target', assetIds: [asset3.id] }),
      ]);
      const movedAssetId = source.albumThumbnailAssetId;
      const remainingAssetId = movedAssetId === asset1.id ? asset2.id : asset1.id;
      const targetBefore = await getAlbumInfo({ id: target.id }, { headers: asBearerAuth(user1.accessToken) });

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ targetAlbumId: target.id, assetIds: [movedAssetId] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: movedAssetId, success: true })]);

      const [{ body: sourceBody }, { body: targetBody }] = await Promise.all([
        request(app).get(`/albums/${source.id}`).set('Authorization', `Bearer ${user1.accessToken}`),
        request(app).get(`/albums/${target.id}`).set('Authorization', `Bearer ${user1.accessToken}`),
      ]);

      expect(sourceBody).toEqual(expect.objectContaining({ assetCount: 1, albumThumbnailAssetId: remainingAssetId }));
      expect(targetBody).toEqual(expect.objectContaining({ assetCount: 2, albumThumbnailAssetId: asset3.id }));
      expect(new Date(targetBody.updatedAt).getTime()).toBeGreaterThan(new Date(targetBefore.updatedAt).getTime());
    });

    it('should require albumAsset.create for an API key', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target, { secret }] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
        utils.createApiKey(user1.accessToken, [Permission.AlbumAssetDelete]),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('x-api-key', secret)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(403);
      expect(body).toEqual(expect.objectContaining({ message: 'Missing required permission: albumAsset.create' }));
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([source.id]));
    });

    it('should move assets with an API key that has albumAsset.create and albumAsset.delete', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target, { secret }] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
        utils.createApiKey(user1.accessToken, [Permission.AlbumAssetCreate, Permission.AlbumAssetDelete]),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('x-api-key', secret)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([target.id]));
    });

    it('should require albumAsset.delete for an API key', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target, { secret }] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
        utils.createApiKey(user1.accessToken, [Permission.AlbumAssetCreate]),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .set('x-api-key', secret)
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(403);
      expect(body).toEqual(expect.objectContaining({ message: 'Missing required permission: albumAsset.delete' }));
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([source.id]));
    });

    it('should not move assets with a shared link', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
      ]);
      const sharedLink = await utils.createSharedLink(user1.accessToken, {
        type: SharedLinkType.Album,
        albumId: source.id,
        allowUpload: true,
      });

      const { status, body } = await request(app)
        .put(`/albums/${source.id}/assets/move`)
        .query({ key: sharedLink.key })
        .send({ targetAlbumId: target.id, assetIds: [asset.id] });

      expect(status).toBe(403);
      expect(body).toEqual(expect.objectContaining({ message: 'Forbidden' }));
      expect(await getAlbumIdsForAsset(user1.accessToken, asset.id)).toEqual(new Set([source.id]));
    });

    describe('compared with adding to the target and removing from the source', () => {
      type Membership = AlbumUserRole | 'none';
      type MoveScenario = {
        name: string;
        source: Membership;
        target: Membership;
        foreignAsset: boolean;
        inTarget: boolean;
        trashed: boolean;
        canMove: boolean;
      };

      const memberships: Membership[] = [AlbumUserRole.Owner, AlbumUserRole.Editor, AlbumUserRole.Viewer, 'none'];
      const canEditAssets = (membership: Membership) =>
        membership === AlbumUserRole.Owner || membership === AlbumUserRole.Editor;

      const scenarios: MoveScenario[] = memberships.flatMap((source) =>
        memberships.flatMap((target) => {
          const canEditBoth = canEditAssets(source) && canEditAssets(target);
          const assetStates = canEditBoth
            ? [false, true].flatMap((foreignAsset) =>
                [false, true].flatMap((inTarget) =>
                  [false, true].map((trashed) => ({ foreignAsset, inTarget, trashed })),
                ),
              )
            : [false, true].map((foreignAsset) => ({ foreignAsset, inTarget: false, trashed: false }));

          return assetStates.map(({ foreignAsset, inTarget, trashed }) => ({
            name: [
              `source ${source}`,
              `target ${target}`,
              foreignAsset ? 'foreign asset' : 'own asset',
              ...(inTarget ? ['already in target'] : []),
              ...(trashed ? ['trashed'] : []),
            ].join(', '),
            source,
            target,
            foreignAsset,
            inTarget,
            trashed,
            canMove: canEditBoth && (!foreignAsset || !trashed || (source === AlbumUserRole.Owner && inTarget)),
          }));
        }),
      );

      const createAlbumFor = (membership: Membership, albumName: string) =>
        membership === AlbumUserRole.Owner
          ? utils.createAlbum(user2.accessToken, { albumName })
          : utils.createAlbum(user1.accessToken, {
              albumName,
              albumUsers: membership === 'none' ? [] : [{ userId: user2.userId, role: membership }],
            });

      const createFixture = async ({ source, target, foreignAsset, inTarget, trashed }: MoveScenario) => {
        const assetOwner = foreignAsset ? user1 : user2;
        const [asset, sourceAlbum, targetAlbum] = await Promise.all([
          utils.createAsset(assetOwner.accessToken),
          createAlbumFor(source, 'source'),
          createAlbumFor(target, 'target'),
        ]);
        const albumIds = inTarget ? [sourceAlbum.id, targetAlbum.id] : [sourceAlbum.id];
        const client = await utils.connectDatabase();
        await client.query('INSERT INTO "album_asset" ("albumId", "assetId") SELECT unnest($1::uuid[]), $2', [
          albumIds,
          asset.id,
        ]);
        if (trashed) {
          await utils.deleteAssets(assetOwner.accessToken, [asset.id]);
        }
        return { assetId: asset.id, sourceId: sourceAlbum.id, targetId: targetAlbum.id };
      };

      const getMembership = async ({ assetId, sourceId, targetId }: Awaited<ReturnType<typeof createFixture>>) => {
        const client = await utils.connectDatabase();
        const { rows } = await client.query<{ albumId: string }>(
          'SELECT "albumId" FROM "album_asset" WHERE "assetId" = $1',
          [assetId],
        );
        const albumIds = new Set(rows.map(({ albumId }) => albumId));
        return { inSource: albumIds.has(sourceId), inTarget: albumIds.has(targetId) };
      };

      it.each(scenarios)('$name', async (scenario) => {
        const [moveFixture, pairFixture] = await Promise.all([createFixture(scenario), createFixture(scenario)]);
        const moved = { inSource: false, inTarget: true };
        const unchanged = { inSource: true, inTarget: scenario.inTarget };

        await request(app)
          .put(`/albums/${pairFixture.targetId}/assets`)
          .set('Authorization', `Bearer ${user2.accessToken}`)
          .send({ ids: [pairFixture.assetId] });
        await request(app)
          .delete(`/albums/${pairFixture.sourceId}/assets`)
          .set('Authorization', `Bearer ${user2.accessToken}`)
          .send({ ids: [pairFixture.assetId] });
        const pairResult = await getMembership(pairFixture);

        const { status, body } = await request(app)
          .put(`/albums/${moveFixture.sourceId}/assets/move`)
          .set('Authorization', `Bearer ${user2.accessToken}`)
          .send({ targetAlbumId: moveFixture.targetId, assetIds: [moveFixture.assetId] });
        const moveResult = await getMembership(moveFixture);

        expect(!pairResult.inSource && pairResult.inTarget).toBe(scenario.canMove);
        expect(moveResult).toEqual(scenario.canMove ? moved : unchanged);
        if (scenario.canMove) {
          expect(status).toBe(200);
          expect(body).toEqual([expect.objectContaining({ id: moveFixture.assetId, success: true })]);
        } else if (status === 200) {
          expect(body).toEqual([
            expect.objectContaining({ id: moveFixture.assetId, success: false, error: 'no_permission' }),
          ]);
        } else {
          const missingPermission = canEditAssets(scenario.source) ? 'albumAsset.create' : 'albumAsset.delete';
          expect(status).toBe(400);
          expect(body).toEqual(errorDto.badRequest(`Not found or no ${missingPermission} access`));
        }
      });
    });
  });

  describe('PUT /albums/:id/assets/move-from-timeline', () => {
    let mover: LoginResponseDto;
    let partner: LoginResponseDto;
    let stranger: LoginResponseDto;

    const getAssetState = async (assetId: string, albumId: string) => {
      const client = await utils.connectDatabase();
      const { rows } = await client.query<{ visibility: AssetVisibility; deletedAt: Date | null }>(
        'SELECT "visibility", "deletedAt" FROM "asset" WHERE "id" = $1',
        [assetId],
      );
      const [asset] = rows;
      const { rowCount } = await client.query('SELECT 1 FROM "album_asset" WHERE "albumId" = $1 AND "assetId" = $2', [
        albumId,
        assetId,
      ]);
      return { inAlbum: rowCount === 1, visibility: asset.visibility, trashed: asset.deletedAt !== null };
    };

    const moveFromTimeline = (albumId: string, assetIds: string[], accessToken = mover.accessToken) =>
      request(app)
        .put(`/albums/${albumId}/assets/move-from-timeline`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ assetIds });

    const untouched = { inAlbum: false, visibility: AssetVisibility.Timeline, trashed: false };
    const moved = { inAlbum: true, visibility: AssetVisibility.Archive, trashed: false };

    beforeAll(async () => {
      [mover, partner, stranger] = await Promise.all([
        utils.userSetup(admin.accessToken, createUserDto.create('timeline-mover')),
        utils.userSetup(admin.accessToken, createUserDto.create('timeline-partner')),
        utils.userSetup(admin.accessToken, createUserDto.create('timeline-stranger')),
      ]);
      await utils.createPartner(partner.accessToken, mover.userId);
    });

    it('should require authentication', async () => {
      const [asset, album] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAlbum(mover.accessToken, { albumName: 'album' }),
      ]);

      const { status } = await request(app)
        .put(`/albums/${album.id}/assets/move-from-timeline`)
        .send({ assetIds: [asset.id] });

      expect(status).toBe(401);
      expect(await getAssetState(asset.id, album.id)).toEqual(untouched);
    });

    it('should add own assets to an own album and archive them', async () => {
      const [asset1, asset2, asset3] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAsset(mover.accessToken),
        utils.createAsset(mover.accessToken),
      ]);
      const album = await utils.createAlbum(mover.accessToken, { albumName: 'album' });

      const { status, body } = await moveFromTimeline(album.id, [asset1.id, asset2.id]);

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: asset1.id, success: true }),
        expect.objectContaining({ id: asset2.id, success: true }),
      ]);
      expect(await getAssetState(asset1.id, album.id)).toEqual(moved);
      expect(await getAssetState(asset2.id, album.id)).toEqual(moved);
      expect(await getAssetState(asset3.id, album.id)).toEqual(untouched);

      const { body: assetBody } = await request(app)
        .get(`/assets/${asset1.id}`)
        .set('Authorization', `Bearer ${mover.accessToken}`);
      expect(assetBody).toEqual(expect.objectContaining({ id: asset1.id, visibility: AssetVisibility.Archive }));

      const { body: albumBody } = await request(app)
        .get(`/albums/${album.id}`)
        .set('Authorization', `Bearer ${mover.accessToken}`);
      expect(albumBody).toEqual(expect.objectContaining({ assetCount: 2, albumThumbnailAssetId: asset1.id }));
      expect(new Date(albumBody.updatedAt).getTime()).toBeGreaterThan(new Date(album.updatedAt).getTime());
    });

    it('should archive an asset that is already in the album', async () => {
      const asset = await utils.createAsset(mover.accessToken);
      const album = await utils.createAlbum(mover.accessToken, { albumName: 'album', assetIds: [asset.id] });

      const { status, body } = await moveFromTimeline(album.id, [asset.id]);

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAssetState(asset.id, album.id)).toEqual(moved);
    });

    it('should add an asset that is already archived', async () => {
      const asset = await utils.createAsset(mover.accessToken);
      await utils.archiveAssets(mover.accessToken, [asset.id]);
      const album = await utils.createAlbum(mover.accessToken, { albumName: 'album' });

      const { status, body } = await moveFromTimeline(album.id, [asset.id]);

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAssetState(asset.id, album.id)).toEqual(moved);
    });

    it('should refuse a partner asset and leave it untouched', async () => {
      const [ownAsset, partnerAsset, album] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAsset(partner.accessToken),
        utils.createAlbum(mover.accessToken, { albumName: 'album' }),
      ]);
      const { status: viewStatus } = await request(app)
        .get(`/assets/${partnerAsset.id}`)
        .set('Authorization', `Bearer ${mover.accessToken}`);
      expect(viewStatus).toBe(200);

      const { status, body } = await moveFromTimeline(album.id, [partnerAsset.id, ownAsset.id]);

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: partnerAsset.id, success: false, error: 'no_permission' }),
        expect.objectContaining({ id: ownAsset.id, success: true }),
      ]);
      expect(await getAssetState(partnerAsset.id, album.id)).toEqual(untouched);
      expect(await getAssetState(ownAsset.id, album.id)).toEqual(moved);
    });

    it('should refuse a locked asset and leave it untouched', async () => {
      const [lockedAsset, album] = await Promise.all([
        utils.createAsset(lockingUser.accessToken),
        utils.createAlbum(lockingUser.accessToken, { albumName: 'album' }),
      ]);
      const { status: lockStatus } = await request(app)
        .put(`/assets/${lockedAsset.id}`)
        .set('Authorization', `Bearer ${lockingUser.accessToken}`)
        .send({ visibility: AssetVisibility.Locked });
      expect(lockStatus).toBe(200);

      const { status, body } = await moveFromTimeline(album.id, [lockedAsset.id], lockingUser.accessToken);

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: lockedAsset.id, success: false, error: 'no_permission' })]);
      expect(await getAssetState(lockedAsset.id, album.id)).toEqual({
        ...untouched,
        visibility: AssetVisibility.Locked,
      });
    });

    it('should report trashed, unknown and repeated assets', async () => {
      const [trashedAsset, strangerAsset, asset, album] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAsset(stranger.accessToken),
        utils.createAsset(mover.accessToken),
        utils.createAlbum(mover.accessToken, { albumName: 'album' }),
      ]);
      await utils.deleteAssets(mover.accessToken, [trashedAsset.id]);
      const unknownAssetId = '00000000-0000-4000-8000-000000000000';

      const { status, body } = await moveFromTimeline(album.id, [
        trashedAsset.id,
        strangerAsset.id,
        unknownAssetId,
        asset.id,
        asset.id,
      ]);

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: trashedAsset.id, success: false, error: 'not_found' }),
        expect.objectContaining({ id: strangerAsset.id, success: false, error: 'not_found' }),
        expect.objectContaining({ id: unknownAssetId, success: false, error: 'not_found' }),
        expect.objectContaining({ id: asset.id, success: true }),
        expect.objectContaining({ id: asset.id, success: false, error: 'duplicate' }),
      ]);
      expect(await getAssetState(trashedAsset.id, album.id)).toEqual({ ...untouched, trashed: true });
      expect(await getAssetState(strangerAsset.id, album.id)).toEqual(untouched);
      expect(await getAssetState(asset.id, album.id)).toEqual(moved);
    });

    it('should not add assets to an album as a viewer', async () => {
      const [asset, album] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAlbum(stranger.accessToken, {
          albumName: 'album',
          albumUsers: [{ userId: mover.userId, role: AlbumUserRole.Viewer }],
        }),
      ]);

      const { status, body } = await moveFromTimeline(album.id, [asset.id]);

      expect(status).toBe(400);
      expect(body).toEqual(expect.objectContaining({ message: 'Not found or no albumAsset.create access' }));
      expect(await getAssetState(asset.id, album.id)).toEqual(untouched);
    });

    it('should require asset.update for an API key', async () => {
      const [asset, album, { secret }] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAlbum(mover.accessToken, { albumName: 'album' }),
        utils.createApiKey(mover.accessToken, [Permission.AlbumAssetCreate]),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/assets/move-from-timeline`)
        .set('x-api-key', secret)
        .send({ assetIds: [asset.id] });

      expect(status).toBe(403);
      expect(body).toEqual(expect.objectContaining({ message: 'Missing required permission: asset.update' }));
      expect(await getAssetState(asset.id, album.id)).toEqual(untouched);
    });

    it('should require albumAsset.create for an API key', async () => {
      const [asset, album, { secret }] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAlbum(mover.accessToken, { albumName: 'album' }),
        utils.createApiKey(mover.accessToken, [Permission.AssetUpdate]),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/assets/move-from-timeline`)
        .set('x-api-key', secret)
        .send({ assetIds: [asset.id] });

      expect(status).toBe(403);
      expect(body).toEqual(expect.objectContaining({ message: 'Missing required permission: albumAsset.create' }));
      expect(await getAssetState(asset.id, album.id)).toEqual(untouched);
    });

    it('should move assets with an API key that has albumAsset.create and asset.update', async () => {
      const [asset, album, { secret }] = await Promise.all([
        utils.createAsset(mover.accessToken),
        utils.createAlbum(mover.accessToken, { albumName: 'album' }),
        utils.createApiKey(mover.accessToken, [Permission.AlbumAssetCreate, Permission.AssetUpdate]),
      ]);

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/assets/move-from-timeline`)
        .set('x-api-key', secret)
        .send({ assetIds: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
      expect(await getAssetState(asset.id, album.id)).toEqual(moved);
    });

    it('should not move assets with a shared link', async () => {
      const asset = await utils.createAsset(mover.accessToken);
      const album = await utils.createAlbum(mover.accessToken, { albumName: 'album' });
      const sharedLink = await utils.createSharedLink(mover.accessToken, {
        type: SharedLinkType.Album,
        albumId: album.id,
        allowUpload: true,
      });

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/assets/move-from-timeline`)
        .query({ key: sharedLink.key })
        .send({ assetIds: [asset.id] });

      expect(status).toBe(403);
      expect(body).toEqual(expect.objectContaining({ message: 'Forbidden' }));
      expect(await getAssetState(asset.id, album.id)).toEqual(untouched);
    });

    describe('compared with adding to the album and archiving', () => {
      type Membership = AlbumUserRole | 'none';
      type AssetKind = 'own' | 'own, already in album' | 'own, archived' | 'own, trashed' | 'partner' | 'shared';
      type TimelineMoveScenario = {
        name: string;
        membership: Membership;
        assetKind: AssetKind;
        pairSucceeds: boolean;
        canMove: boolean;
      };

      const memberships: Membership[] = [AlbumUserRole.Owner, AlbumUserRole.Editor, AlbumUserRole.Viewer, 'none'];
      const assetKinds: AssetKind[] = [
        'own',
        'own, already in album',
        'own, archived',
        'own, trashed',
        'partner',
        'shared',
      ];
      const canEditAssets = (membership: Membership) =>
        membership === AlbumUserRole.Owner || membership === AlbumUserRole.Editor;

      const scenarios: TimelineMoveScenario[] = memberships.flatMap((membership) =>
        assetKinds.map((assetKind) => {
          const pairSucceeds = canEditAssets(membership) && assetKind.startsWith('own');
          return {
            name: `album ${membership}, ${assetKind} asset`,
            membership,
            assetKind,
            pairSucceeds,
            canMove: pairSucceeds && assetKind !== 'own, trashed',
          };
        }),
      );

      const createAlbumFor = (membership: Membership) =>
        membership === AlbumUserRole.Owner
          ? utils.createAlbum(mover.accessToken, { albumName: 'album' })
          : utils.createAlbum(stranger.accessToken, {
              albumName: 'album',
              albumUsers: membership === 'none' ? [] : [{ userId: mover.userId, role: membership }],
            });

      const createAssetFor = async (assetKind: AssetKind) => {
        if (assetKind === 'partner') {
          return utils.createAsset(partner.accessToken);
        }

        if (assetKind === 'shared') {
          const asset = await utils.createAsset(stranger.accessToken);
          await utils.createAlbum(stranger.accessToken, {
            albumName: 'carrier',
            assetIds: [asset.id],
            albumUsers: [{ userId: mover.userId, role: AlbumUserRole.Viewer }],
          });
          return asset;
        }

        const asset = await utils.createAsset(mover.accessToken);
        if (assetKind === 'own, archived') {
          await utils.archiveAssets(mover.accessToken, [asset.id]);
        } else if (assetKind === 'own, trashed') {
          await utils.deleteAssets(mover.accessToken, [asset.id]);
        }
        return asset;
      };

      const createFixture = async ({ membership, assetKind }: TimelineMoveScenario) => {
        const [asset, album] = await Promise.all([createAssetFor(assetKind), createAlbumFor(membership)]);
        if (assetKind === 'own, already in album') {
          const client = await utils.connectDatabase();
          await client.query('INSERT INTO "album_asset" ("albumId", "assetId") VALUES ($1, $2)', [album.id, asset.id]);
        }
        return { assetId: asset.id, albumId: album.id };
      };

      it.each(scenarios)('$name', async (scenario) => {
        const [moveFixture, pairFixture] = await Promise.all([createFixture(scenario), createFixture(scenario)]);
        const before = await getAssetState(moveFixture.assetId, moveFixture.albumId);

        const { status: addStatus, body: addBody } = await request(app)
          .put(`/albums/${pairFixture.albumId}/assets`)
          .set('Authorization', `Bearer ${mover.accessToken}`)
          .send({ ids: [pairFixture.assetId] });
        const { status: archiveStatus } = await request(app)
          .patch('/assets')
          .set('Authorization', `Bearer ${mover.accessToken}`)
          .send({ ids: [pairFixture.assetId], visibility: AssetVisibility.Archive });
        const pairSucceeded =
          addStatus === 200 && (addBody[0].success || addBody[0].error === 'duplicate') && archiveStatus === 204;

        const { status, body } = await moveFromTimeline(moveFixture.albumId, [moveFixture.assetId]);
        const after = await getAssetState(moveFixture.assetId, moveFixture.albumId);

        expect(pairSucceeded).toBe(scenario.pairSucceeds);
        expect(after).toEqual(scenario.canMove ? moved : before);
        if (scenario.canMove) {
          expect(status).toBe(200);
          expect(body).toEqual([expect.objectContaining({ id: moveFixture.assetId, success: true })]);
        } else if (canEditAssets(scenario.membership)) {
          expect(status).toBe(200);
          expect(body).toEqual([
            expect.objectContaining({
              id: moveFixture.assetId,
              success: false,
              error: scenario.assetKind === 'own, trashed' ? 'not_found' : 'no_permission',
            }),
          ]);
        } else {
          expect(status).toBe(400);
          expect(body).toEqual(expect.objectContaining({ message: 'Not found or no albumAsset.create access' }));
        }
      });
    });
  });

  describe('POST /search/metadata as the move duplicates lookup', () => {
    it('should return only the selected assets that are in both albums', async () => {
      const [inBoth, archivedInBoth, onlyInSource, notSelected] = await Promise.all([
        utils.createAsset(user1.accessToken),
        utils.createAsset(user1.accessToken, { visibility: AssetVisibility.Archive }),
        utils.createAsset(user1.accessToken),
        utils.createAsset(user1.accessToken),
      ]);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, {
          albumName: 'source',
          assetIds: [inBoth.id, archivedInBoth.id, onlyInSource.id, notSelected.id],
        }),
        utils.createAlbum(user1.accessToken, {
          albumName: 'target',
          assetIds: [inBoth.id, archivedInBoth.id, notSelected.id],
        }),
      ]);

      const found = await findInBothAlbums(user1.accessToken, source.id, target.id, [
        inBoth.id,
        archivedInBoth.id,
        onlyInSource.id,
      ]);

      expect(found).toEqual(new Set([inBoth.id, archivedInBoth.id]));
    });

    it('should accept a selection of 1000 assets in one request', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user1.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target', assetIds: [asset.id] }),
      ]);
      const selection = [asset.id, ...Array.from({ length: 999 }, () => crypto.randomUUID())];

      expect(await findInBothAlbums(user1.accessToken, source.id, target.id, selection)).toEqual(new Set([asset.id]));
    });

    it('should not reveal the assets of an album the user cannot read', async () => {
      const asset = await utils.createAsset(user2.accessToken);
      const [source, target] = await Promise.all([
        utils.createAlbum(user2.accessToken, { albumName: 'source', assetIds: [asset.id] }),
        utils.createAlbum(user1.accessToken, { albumName: 'target' }),
      ]);

      const { status } = await request(app)
        .post('/search/metadata')
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ filter: { albumIds: { all: [source.id, target.id] }, or: [{ id: { eq: asset.id } }] }, size: 1000 });

      expect(status).toBe(400);
    });
  });
});

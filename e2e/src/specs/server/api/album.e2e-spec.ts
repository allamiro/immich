import {
  addAssetsToAlbum,
  AlbumResponseDto,
  AlbumUserRole,
  AssetMediaResponseDto,
  AssetOrder,
  deleteUserAdmin,
  getAlbumInfo,
  getAllAlbums,
  LoginResponseDto,
  Permission,
  SharedLinkType,
} from '@immich/sdk';
import { createUserDto } from 'src/fixtures.js';
import { errorDto } from 'src/responses.js';
import { app, asBearerAuth, utils } from 'src/utils.js';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const user1SharedEditorUser = 'user1SharedEditorUser';
const user1SharedViewerUser = 'user1SharedViewerUser';
const user1SharedLink = 'user1SharedLink';
const user1NotShared = 'user1NotShared';
const user2SharedUser = 'user2SharedUser';
const user2SharedLink = 'user2SharedLink';
const user2NotShared = 'user2NotShared';
const user4DeletedAsset = 'user4DeletedAsset';
const user4Empty = 'user4Empty';

const getAlbumIdsForAsset = async (accessToken: string, assetId: string) => {
  const albums = await getAllAlbums({ assetId }, { headers: asBearerAuth(accessToken) });
  return new Set(albums.map(({ id }) => id));
};

describe('/albums', () => {
  let admin: LoginResponseDto;
  let user1: LoginResponseDto;
  let user1Asset1: AssetMediaResponseDto;
  let user1Asset2: AssetMediaResponseDto;
  let user4Asset1: AssetMediaResponseDto;
  let user1Albums: AlbumResponseDto[];
  let user2: LoginResponseDto;
  let user2Albums: AlbumResponseDto[];
  let deletedAssetAlbum: AlbumResponseDto;
  let user3: LoginResponseDto; // deleted
  let user4: LoginResponseDto;

  beforeAll(async () => {
    await utils.resetDatabase();

    admin = await utils.adminSetup();

    [user1, user2, user3, user4] = await Promise.all([
      utils.userSetup(admin.accessToken, createUserDto.user1),
      utils.userSetup(admin.accessToken, createUserDto.user2),
      utils.userSetup(admin.accessToken, createUserDto.user3),
      utils.userSetup(admin.accessToken, createUserDto.user4),
    ]);

    [user1Asset1, user1Asset2, user4Asset1] = await Promise.all([
      utils.createAsset(user1.accessToken, { isFavorite: true }),
      utils.createAsset(user1.accessToken),
      utils.createAsset(user1.accessToken),
    ]);

    [user1Albums, user2Albums, deletedAssetAlbum] = await Promise.all([
      Promise.all([
        utils.createAlbum(user1.accessToken, {
          albumName: user1SharedEditorUser,
          albumUsers: [
            { userId: admin.userId, role: AlbumUserRole.Editor },
            { userId: user2.userId, role: AlbumUserRole.Editor },
          ],
          assetIds: [user1Asset1.id],
        }),
        utils.createAlbum(user1.accessToken, {
          albumName: user1SharedLink,
          assetIds: [user1Asset1.id],
        }),
        utils.createAlbum(user1.accessToken, {
          albumName: user1NotShared,
          assetIds: [user1Asset1.id, user1Asset2.id],
        }),
        utils.createAlbum(user1.accessToken, {
          albumName: user1SharedViewerUser,
          albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Viewer }],
          assetIds: [user1Asset1.id],
        }),
      ]),
      Promise.all([
        utils.createAlbum(user2.accessToken, {
          albumName: user2SharedUser,
          albumUsers: [
            { userId: user1.userId, role: AlbumUserRole.Editor },
            { userId: user3.userId, role: AlbumUserRole.Editor },
          ],
        }),
        utils.createAlbum(user2.accessToken, { albumName: user2SharedLink }),
        utils.createAlbum(user2.accessToken, { albumName: user2NotShared }),
      ]),
      utils.createAlbum(user4.accessToken, { albumName: user4DeletedAsset }),
      utils.createAlbum(user4.accessToken, { albumName: user4Empty }),
      utils.createAlbum(user3.accessToken, {
        albumName: 'Deleted',
        albumUsers: [{ userId: user1.userId, role: AlbumUserRole.Editor }],
      }),
    ]);

    await Promise.all([
      addAssetsToAlbum(
        { id: user2Albums[0].id, bulkIdsDto: { ids: [user1Asset1.id, user1Asset2.id] } },
        { headers: asBearerAuth(user1.accessToken) },
      ),
      addAssetsToAlbum(
        { id: deletedAssetAlbum.id, bulkIdsDto: { ids: [user4Asset1.id] } },
        { headers: asBearerAuth(user4.accessToken) },
      ),
      // add shared link to user1SharedLink album
      utils.createSharedLink(user1.accessToken, {
        type: SharedLinkType.Album,
        albumId: user1Albums[1].id,
      }),
      // add shared link to user2SharedLink album
      utils.createSharedLink(user2.accessToken, {
        type: SharedLinkType.Album,
        albumId: user2Albums[1].id,
      }),
    ]);

    // eslint-disable-next-line unicorn/no-unreadable-array-destructuring
    [user2Albums[0]] = await Promise.all([
      getAlbumInfo({ id: user2Albums[0].id }, { headers: asBearerAuth(user2.accessToken) }),
      deleteUserAdmin({ id: user3.userId, userAdminDeleteDto: {} }, { headers: asBearerAuth(admin.accessToken) }),
      utils.deleteAssets(user1.accessToken, [user4Asset1.id]),
    ]);
  });

  describe('GET /albums', () => {
    it("should not show other users' favorites", async () => {
      const { status, body } = await request(app)
        .get(`/albums/${user1Albums[0].id}`)
        .set('Authorization', `Bearer ${user2.accessToken}`);
      expect(status).toEqual(200);
      expect(body).toEqual({
        ...user1Albums[0],
        contributorCounts: [{ userId: user1.userId, assetCount: 1 }],
        lastModifiedAssetTimestamp: expect.any(String),
        startDate: expect.any(String),
        endDate: expect.any(String),
        shared: true,
        albumUsers: expect.any(Array),
      });
    });

    it('should not return shared albums with a deleted owner', async () => {
      const { status, body } = await request(app)
        .get('/albums?isShared=true')
        .set('Authorization', `Bearer ${user1.accessToken}`);

      expect(status).toBe(200);
      expect(body).toHaveLength(4);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            albumName: user1SharedLink,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1SharedEditorUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1SharedViewerUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user2SharedUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user2.userId }) },
            ]),
            shared: true,
          }),
        ]),
      );
    });

    it('should return the album collection including owned and shared', async () => {
      const { status, body } = await request(app).get('/albums').set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(5);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            albumName: user1SharedEditorUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1SharedViewerUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1SharedLink,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1NotShared,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: false,
          }),
          expect.objectContaining({
            albumName: user2SharedUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user2.userId }) },
            ]),
            shared: true,
          }),
        ]),
      );
    });

    it('should return the album collection filtered by isShared', async () => {
      const { status, body } = await request(app)
        .get('/albums?isShared=true')
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(4);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            albumName: user1SharedEditorUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1SharedViewerUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user1SharedLink,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: true,
          }),
          expect.objectContaining({
            albumName: user2SharedUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user2.userId }) },
            ]),
            shared: true,
          }),
        ]),
      );
    });

    it('should return the album collection filtered by NOT isShared', async () => {
      const { status, body } = await request(app)
        .get('/albums?isShared=false')
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(1);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            albumName: user1NotShared,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) },
            ]),
            shared: false,
          }),
        ]),
      );
    });

    it('should return only owned albums when filtered by isOwned=true', async () => {
      const { status, body } = await request(app)
        .get('/albums?isOwned=true')
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(4);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ albumName: user1SharedEditorUser }),
          expect.objectContaining({ albumName: user1SharedViewerUser }),
          expect.objectContaining({ albumName: user1SharedLink }),
          expect.objectContaining({ albumName: user1NotShared }),
        ]),
      );
    });

    it('should return only shared-with-me albums when filtered by isOwned=false', async () => {
      const { status, body } = await request(app)
        .get('/albums?isOwned=false')
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(1);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            albumName: user2SharedUser,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user2.userId }) },
            ]),
          }),
        ]),
      );
    });

    it('should return owned shared-out albums when filtered by isOwned=true&ishared=true', async () => {
      const { status, body } = await request(app)
        .get('/albums?isOwned=true&isShared=true')
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(3);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ albumName: user1SharedEditorUser }),
          expect.objectContaining({ albumName: user1SharedViewerUser }),
          expect.objectContaining({ albumName: user1SharedLink }),
        ]),
      );
    });

    it('should return empty list when filtered by isOwned=false&isShared=false', async () => {
      const { status, body } = await request(app)
        .get('/albums?isOwned=false&isShared=false')
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(0);
    });

    it('should return the album collection filtered by assetId', async () => {
      const { status, body } = await request(app)
        .get(`/albums?assetId=${user1Asset2.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(2);
    });

    it('should return the album collection filtered by assetId and ignores isShared=true', async () => {
      const { status, body } = await request(app)
        .get(`/albums?isShared=true&assetId=${user1Asset1.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(5);
    });

    it('should return the album collection filtered by assetId and ignores isShared=false', async () => {
      const { status, body } = await request(app)
        .get(`/albums?isShared=false&assetId=${user1Asset1.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(200);
      expect(body).toHaveLength(5);
    });

    it('should return empty albums and albums where all assets are deleted', async () => {
      const { status, body } = await request(app).get('/albums').set('Authorization', `Bearer ${user4.accessToken}`);
      expect(status).toBe(200);
      expect(body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            albumName: user4DeletedAsset,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user4.userId }) },
            ]),
            shared: false,
          }),
          expect.objectContaining({
            albumName: user4Empty,
            albumUsers: expect.arrayContaining([
              { role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user4.userId }) },
            ]),
            shared: false,
          }),
        ]),
      );
    });
  });

  describe('GET /albums/:id', () => {
    it('should return album info for own album', async () => {
      const { status, body } = await request(app)
        .get(`/albums/${user1Albums[0].id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);

      expect(status).toBe(200);
      expect(body).toEqual({
        ...user1Albums[0],
        contributorCounts: [{ userId: user1.userId, assetCount: 1 }],
        lastModifiedAssetTimestamp: expect.any(String),
        startDate: expect.any(String),
        endDate: expect.any(String),
        albumUsers: expect.any(Array),
        shared: true,
      });
    });

    it('should return album info for shared album (editor)', async () => {
      const { status, body } = await request(app)
        .get(`/albums/${user2Albums[0].id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);

      expect(status).toBe(200);
      expect(body).toMatchObject({ id: user2Albums[0].id });
    });

    it('should return album info for shared album (viewer)', async () => {
      const { status, body } = await request(app)
        .get(`/albums/${user1Albums[3].id}`)
        .set('Authorization', `Bearer ${user2.accessToken}`);

      expect(status).toBe(200);
      expect(body).toMatchObject({ id: user1Albums[3].id });
    });

    it('should return album info', async () => {
      const { status, body } = await request(app)
        .get(`/albums/${user1Albums[0].id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);

      expect(status).toBe(200);
      expect(body).toEqual({
        ...user1Albums[0],
        contributorCounts: [{ userId: user1.userId, assetCount: 1 }],
        assetCount: 1,
        lastModifiedAssetTimestamp: expect.any(String),
        endDate: expect.any(String),
        startDate: expect.any(String),
        albumUsers: expect.any(Array),
        shared: true,
      });
    });

    it('should not count trashed assets', async () => {
      await utils.deleteAssets(user1.accessToken, [user1Asset2.id]);

      const { status, body } = await request(app)
        .get(`/albums/${user2Albums[0].id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);

      expect(status).toBe(200);
      expect(body).toEqual(
        expect.objectContaining({
          contributorCounts: [{ userId: user1.userId, assetCount: 1 }],
          assetCount: 1,
          lastModifiedAssetTimestamp: expect.any(String),
          endDate: expect.any(String),
          startDate: expect.any(String),
          albumUsers: expect.any(Array),
          shared: true,
        }),
      );
    });
  });

  describe('GET /albums/statistics', () => {
    it('should return total count of albums the user has access to', async () => {
      const { status, body } = await request(app)
        .get('/albums/statistics')
        .set('Authorization', `Bearer ${user1.accessToken}`);

      expect(status).toBe(200);
      expect(body).toEqual({ owned: 4, shared: 4, notShared: 1 });
    });
  });

  describe('POST /albums', () => {
    it('should create an album', async () => {
      const { status, body } = await request(app)
        .post('/albums')
        .send({ albumName: 'New album' })
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(201);
      expect(body).toEqual({
        id: expect.any(String),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
        albumName: 'New album',
        description: '',
        albumThumbnailAssetId: null,
        shared: false,
        albumUsers: [{ role: AlbumUserRole.Owner, user: expect.objectContaining({ id: user1.userId }) }],
        hasSharedLink: false,
        assetCount: 0,
        isActivityEnabled: true,
        order: AssetOrder.Desc,
        isPinned: false,
      });
    });

    it('should deduplicate owner from albumUsers on create', async () => {
      const { status, body } = await request(app)
        .post('/albums')
        .send({ albumName: 'New album', albumUsers: [{ role: AlbumUserRole.Editor, userId: user1.userId }] })
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(status).toBe(201);
      expect(body.albumUsers).toHaveLength(1);
      expect(body.albumUsers[0]).toMatchObject({ role: AlbumUserRole.Owner, user: { id: user1.userId } });
    });
  });

  describe('PUT /albums/:id/assets', () => {
    it('should be able to add own asset to own album', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const { status, body } = await request(app)
        .put(`/albums/${user1Albums[0].id}/assets`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ ids: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
    });

    it('should be able to add own asset to shared album', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const { status, body } = await request(app)
        .put(`/albums/${user2Albums[0].id}/assets`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ ids: [asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: asset.id, success: true })]);
    });

    it('should not be able to add assets to album as a viewer', async () => {
      const asset = await utils.createAsset(user2.accessToken);
      const { status, body } = await request(app)
        .put(`/albums/${user1Albums[3].id}/assets`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ ids: [asset.id] });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Not found or no albumAsset.create access'));
    });

    it('should add duplicate assets only once', async () => {
      const asset = await utils.createAsset(user1.accessToken);
      const { status, body } = await request(app)
        .put(`/albums/${user1Albums[0].id}/assets`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ ids: [asset.id, asset.id] });

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: asset.id, success: true }),
        expect.objectContaining({ id: asset.id, success: false, error: 'duplicate' }),
      ]);
    });
  });

  describe('PATCH /albums/:id', () => {
    it('should update an album', async () => {
      const album = await utils.createAlbum(user1.accessToken, {
        albumName: 'New album',
      });
      const { status, body } = await request(app)
        .patch(`/albums/${album.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({
          albumName: 'New album name',
          description: 'An album description',
        });
      expect(status).toBe(200);
      expect(body).toEqual({
        ...album,
        updatedAt: expect.any(String),
        albumName: 'New album name',
        description: 'An album description',
      });
    });

    it('should not be able to update as a viewer', async () => {
      const { status, body } = await request(app)
        .patch(`/albums/${user1Albums[3].id}`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ albumName: 'New album name' });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Not found or no album.update access'));
    });

    it('should be able to update as an editor', async () => {
      const { status, body } = await request(app)
        .patch(`/albums/${user1Albums[0].id}`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ albumName: 'New album name' });

      expect(status).toBe(200);
      expect(body).toEqual(
        expect.objectContaining({
          id: user1Albums[0].id,
          albumName: 'New album name',
        }),
      );
    });
  });

  describe('DELETE /albums/:id/assets', () => {
    it('should be able to remove foreign asset from owned album', async () => {
      const { status, body } = await request(app)
        .delete(`/albums/${user2Albums[0].id}/assets`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ ids: [user1Asset1.id] });

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({
          id: user1Asset1.id,
          success: true,
        }),
      ]);
    });

    it('should be able to remove foreign asset from shared album as an editor', async () => {
      const { status, body } = await request(app)
        .delete(`/albums/${user1Albums[0].id}/assets`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ ids: [user1Asset1.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: user1Asset1.id, success: true })]);
    });

    it('should be able to remove own asset from own album', async () => {
      const { status, body } = await request(app)
        .delete(`/albums/${user1Albums[2].id}/assets`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ ids: [user1Asset1.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: user1Asset1.id, success: true })]);
    });

    it('should be able to remove own asset from shared album', async () => {
      const { status, body } = await request(app)
        .delete(`/albums/${user2Albums[0].id}/assets`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ ids: [user1Asset2.id] });

      expect(status).toBe(200);
      expect(body).toEqual([expect.objectContaining({ id: user1Asset2.id, success: true })]);
    });

    it('should not be able to remove assets from album as a viewer', async () => {
      const { status, body } = await request(app)
        .delete(`/albums/${user1Albums[3].id}/assets`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ ids: [user1Asset1.id] });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Not found or no albumAsset.delete access'));
    });

    it('should remove duplicate assets only once', async () => {
      const { status, body } = await request(app)
        .delete(`/albums/${user1Albums[1].id}/assets`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ ids: [user1Asset1.id, user1Asset1.id] });

      expect(status).toBe(200);
      expect(body).toEqual([
        expect.objectContaining({ id: user1Asset1.id, success: true }),
        expect.objectContaining({ id: user1Asset1.id, success: false, error: 'not_found' }),
      ]);
    });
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
          expect(status).toBe(400);
        }
      });
    });
  });

  describe('PUT :id/users', () => {
    let album: AlbumResponseDto;

    beforeEach(async () => {
      album = await utils.createAlbum(user1.accessToken, {
        albumName: 'testAlbum',
      });
    });

    it('should be able to add user to own album', async () => {
      const { status, body } = await request(app)
        .put(`/albums/${album.id}/users`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }] });

      expect(status).toBe(200);
      expect(body).toEqual(
        expect.objectContaining({
          albumUsers: expect.arrayContaining([
            expect.objectContaining({
              user: expect.objectContaining({ id: user2.userId }),
            }),
          ]),
        }),
      );
    });

    it('should not be able to share album with owner', async () => {
      const { status, body } = await request(app)
        .put(`/albums/${album.id}/users`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ albumUsers: [{ userId: user1.userId, role: AlbumUserRole.Editor }] });

      expect(status).toBe(200);
      expect(body.albumUsers.length).toEqual(1);
    });

    it('should not be able to add existing user to shared album', async () => {
      await request(app)
        .put(`/albums/${album.id}/users`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }] });

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/users`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }] });

      expect(status).toBe(200);
      expect(body.albumUsers.length).toEqual(2);
    });
  });

  describe('PUT :id/user/:userId', () => {
    it('should allow the album owner to change the role of a shared user', async () => {
      const album = await utils.createAlbum(user1.accessToken, {
        albumName: 'testAlbum',
        albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Viewer }],
      });

      expect(album.albumUsers[1].role).toEqual(AlbumUserRole.Viewer);

      const { status } = await request(app)
        .put(`/albums/${album.id}/user/${user2.userId}`)
        .set('Authorization', `Bearer ${user1.accessToken}`)
        .send({ role: AlbumUserRole.Editor });

      expect(status).toBe(204);

      // Get album to verify the role change
      const { body } = await request(app)
        .get(`/albums/${album.id}`)
        .set('Authorization', `Bearer ${user1.accessToken}`);
      expect(body).toEqual(
        expect.objectContaining({
          albumUsers: [
            expect.objectContaining({ role: AlbumUserRole.Owner }),
            expect.objectContaining({ role: AlbumUserRole.Editor }),
          ],
        }),
      );
    });

    it('should not allow a shared user to change the role of another shared user', async () => {
      const album = await utils.createAlbum(user1.accessToken, {
        albumName: 'testAlbum',
        albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Viewer }],
      });

      expect(album.albumUsers[1].role).toEqual(AlbumUserRole.Viewer);

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/user/${user2.userId}`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ role: AlbumUserRole.Editor });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('Not found or no album.share access'));
    });

    it('should not allow an editor to change the role of an owner', async () => {
      const album = await utils.createAlbum(user1.accessToken, {
        albumName: 'testAlbum',
        albumUsers: [{ userId: user2.userId, role: AlbumUserRole.Editor }],
      });

      expect(album.albumUsers[1].role).toEqual(AlbumUserRole.Editor);

      const { status, body } = await request(app)
        .put(`/albums/${album.id}/user/${user1.userId}`)
        .set('Authorization', `Bearer ${user2.accessToken}`)
        .send({ role: AlbumUserRole.Editor });

      expect(status).toBe(400);
      expect(body).toEqual(errorDto.badRequest('User is owner'));
    });
  });
});

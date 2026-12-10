import { Writable } from 'node:stream';
import { SyncEntityType, SyncRequestType } from 'src/enum.js';
import { SyncTestContext } from 'test/medium.factory.js';
import { getKyselyDB, wait } from 'test/utils.js';

const setup = async () => {
  const db = await getKyselyDB();
  const ctx = new SyncTestContext(db);
  const { auth, user, session } = await ctx.newSyncAuthUser();
  return { auth, user, session, ctx };
};

class ChangeAfterFirstLineStream extends Writable {
  lines: string[] = [];

  constructor(private change: () => Promise<unknown>) {
    super({ highWaterMark: 1 });
  }

  // eslint-disable-next-line unicorn/prefer-private-class-fields
  _write(chunk: any, _encoding: string, callback: (error?: Error | null) => void) {
    this.lines.push(chunk.toString());

    if (this.lines.length === 1) {
      this.change()
        .then(() => callback())
        .catch(callback);
      return;
    }

    setImmediate(callback);
  }

  getResponse() {
    return this.lines.map((line) => JSON.parse(line) as { type: SyncEntityType; data: Record<string, unknown> });
  }
}

describe('sync snapshot', () => {
  it('should send the asset of every exif it sends when the asset changes mid-stream', async () => {
    const { auth, ctx } = await setup();
    const { asset } = await ctx.newAsset({ ownerId: auth.user.id });
    await ctx.newExif({ assetId: asset.id, make: 'Canon' });
    await wait(2);

    const stream = new ChangeAfterFirstLineStream(() =>
      ctx.database.updateTable('asset').set({ isFavorite: true }).where('id', '=', asset.id).execute(),
    );
    await ctx.sut.stream(auth, stream, {
      types: [SyncRequestType.UsersV1, SyncRequestType.AssetsV2, SyncRequestType.AssetExifsV1],
    });

    expect(stream.getResponse()).toEqual([
      expect.objectContaining({ type: SyncEntityType.UserV1 }),
      expect.objectContaining({ type: SyncEntityType.AssetV2, data: expect.objectContaining({ id: asset.id }) }),
      expect.objectContaining({
        type: SyncEntityType.AssetExifV1,
        data: expect.objectContaining({ assetId: asset.id }),
      }),
      expect.objectContaining({ type: SyncEntityType.SyncCompleteV1 }),
    ]);
  });

  it('should send the album of every album asset it sends when the album changes mid-stream', async () => {
    const { auth, ctx } = await setup();
    const { asset } = await ctx.newAsset({ ownerId: auth.user.id });
    const { album } = await ctx.newAlbum({ ownerId: auth.user.id }, [asset.id]);
    await wait(2);

    const stream = new ChangeAfterFirstLineStream(() =>
      ctx.database.updateTable('album').set({ albumName: 'Renamed' }).where('id', '=', album.id).execute(),
    );
    await ctx.sut.stream(auth, stream, {
      types: [SyncRequestType.AssetsV2, SyncRequestType.AlbumsV2, SyncRequestType.AlbumToAssetsV1],
    });

    expect(stream.getResponse()).toEqual([
      expect.objectContaining({ type: SyncEntityType.AssetV2, data: expect.objectContaining({ id: asset.id }) }),
      expect.objectContaining({ type: SyncEntityType.AlbumV2, data: expect.objectContaining({ id: album.id }) }),
      expect.objectContaining({
        type: SyncEntityType.AlbumToAssetV1,
        data: { albumId: album.id, assetId: asset.id },
      }),
      expect.objectContaining({ type: SyncEntityType.SyncCompleteV1 }),
    ]);
  });
});

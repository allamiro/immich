import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/infrastructure/repositories/remote_album.repository.dart';
import 'package:immich_mobile/infrastructure/repositories/remote_asset.repository.dart';

import '../repository_context.dart';

void main() {
  late MediumRepositoryContext ctx;
  late RemoteAlbumRepository sut;
  late RemoteAssetRepository assetRepository;
  late String userId;

  setUp(() async {
    ctx = MediumRepositoryContext();
    sut = RemoteAlbumRepository(ctx.db);
    assetRepository = RemoteAssetRepository(ctx.db);
    userId = (await ctx.newUser()).id;
  });

  tearDown(() async {
    await ctx.dispose();
  });

  Future<List<String>> assetIdsOf(String albumId) async {
    final assets = await sut.getAssets(albumId);
    return assets.map((asset) => asset.id).toList();
  }

  Future<AssetVisibility?> visibilityOf(String assetId) async => (await assetRepository.get(assetId))?.visibility;

  group('TimelineMoveToAlbum moveTimelineAssets', () {
    test('adds the given assets to the album and archives them', () async {
      final album = await ctx.newRemoteAlbum(ownerId: userId);
      final moved = await ctx.newRemoteAsset(ownerId: userId, visibility: AssetVisibility.timeline);
      final kept = await ctx.newRemoteAsset(ownerId: userId, visibility: AssetVisibility.timeline);

      await sut.moveTimelineAssets(album.id, [moved.id]);

      expect(await assetIdsOf(album.id), [moved.id]);
      expect(await visibilityOf(moved.id), AssetVisibility.archive);
      expect(await visibilityOf(kept.id), AssetVisibility.timeline);
    });

    test('archives an asset that is already in the album without adding it twice', () async {
      final album = await ctx.newRemoteAlbum(ownerId: userId);
      final asset = await ctx.newRemoteAsset(ownerId: userId, visibility: AssetVisibility.timeline);
      await ctx.newRemoteAlbumAsset(albumId: album.id, assetId: asset.id);

      await sut.moveTimelineAssets(album.id, [asset.id]);

      expect(await assetIdsOf(album.id), [asset.id]);
      expect(await visibilityOf(asset.id), AssetVisibility.archive);
    });

    test('keeps the assets in their other albums', () async {
      final album = await ctx.newRemoteAlbum(ownerId: userId);
      final otherAlbum = await ctx.newRemoteAlbum(ownerId: userId);
      final asset = await ctx.newRemoteAsset(ownerId: userId, visibility: AssetVisibility.timeline);
      await ctx.newRemoteAlbumAsset(albumId: otherAlbum.id, assetId: asset.id);

      await sut.moveTimelineAssets(album.id, [asset.id]);

      expect(await assetIdsOf(otherAlbum.id), [asset.id]);
      expect(await assetIdsOf(album.id), [asset.id]);
    });

    test('sets the first moved asset as thumbnail when the album has no thumbnail', () async {
      final album = await ctx.newRemoteAlbum(ownerId: userId);
      final first = await ctx.newRemoteAsset(ownerId: userId);
      final second = await ctx.newRemoteAsset(ownerId: userId);

      await sut.moveTimelineAssets(album.id, [first.id, second.id]);

      expect((await sut.get(album.id))?.thumbnailAssetId, first.id);
    });

    test('preserves an existing thumbnail of the album', () async {
      final thumbnail = await ctx.newRemoteAsset(ownerId: userId);
      final album = await ctx.newRemoteAlbum(ownerId: userId, thumbnailAssetId: thumbnail.id);
      final asset = await ctx.newRemoteAsset(ownerId: userId);

      await sut.moveTimelineAssets(album.id, [asset.id]);

      expect((await sut.get(album.id))?.thumbnailAssetId, thumbnail.id);
    });

    test('changes nothing when there are no assets to move', () async {
      final album = await ctx.newRemoteAlbum(ownerId: userId);
      final asset = await ctx.newRemoteAsset(ownerId: userId, visibility: AssetVisibility.timeline);

      await sut.moveTimelineAssets(album.id, []);

      expect(await assetIdsOf(album.id), isEmpty);
      expect(await visibilityOf(asset.id), AssetVisibility.timeline);
    });

    test('rolls back the whole move when the thumbnail update fails', () async {
      final album = await ctx.newRemoteAlbum(ownerId: userId);
      final asset = await ctx.newRemoteAsset(ownerId: userId, visibility: AssetVisibility.timeline);
      await ctx.db.customStatement(
        'CREATE TRIGGER reject_thumbnail_update BEFORE UPDATE OF thumbnail_asset_id ON remote_album_entity '
        "BEGIN SELECT RAISE(ABORT, 'thumbnail update rejected'); END",
      );

      await expectLater(sut.moveTimelineAssets(album.id, [asset.id]), throwsA(isA<SqliteException>()));

      expect(await assetIdsOf(album.id), isEmpty);
      expect(await visibilityOf(asset.id), AssetVisibility.timeline);
      expect((await sut.get(album.id))?.thumbnailAssetId, isNull);
    });
  });
}

import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/album/album.model.dart';
import 'package:immich_mobile/domain/services/remote_album.service.dart';
import 'package:immich_mobile/infrastructure/repositories/remote_album.repository.dart';
import 'package:immich_mobile/providers/infrastructure/album.provider.dart';
import 'package:mocktail/mocktail.dart';

import '../../infrastructure/repository.mock.dart';
import '../../medium/repository_context.dart';
import '../../service.mocks.dart';

void main() {
  late MediumRepositoryContext ctx;
  late MockAlbumApiRepository albumApiRepository;
  late ProviderContainer container;

  setUp(() {
    ctx = MediumRepositoryContext();
    albumApiRepository = MockAlbumApiRepository();
    container = ProviderContainer(
      overrides: [
        remoteAlbumServiceProvider.overrideWithValue(
          RemoteAlbumService(RemoteAlbumRepository(ctx.db), albumApiRepository, MockForegroundUploadService()),
        ),
      ],
    );
  });

  tearDown(() async {
    container.dispose();
    await ctx.dispose();
  });

  RemoteAlbum albumInState(String albumId) =>
      container.read(remoteAlbumProvider).albums.singleWhere((album) => album.id == albumId);

  group('TimelineMoveToAlbum RemoteAlbumNotifier.moveTimelineAssets', () {
    test('updates the asset count and thumbnail of the album in the state', () async {
      final user = await ctx.newUser();
      final album = await ctx.newRemoteAlbum(ownerId: user.id);
      final moved = await ctx.newRemoteAsset(ownerId: user.id);
      final failed = await ctx.newRemoteAsset(ownerId: user.id);
      when(
        () => albumApiRepository.moveTimelineAssets(album.id, [moved.id, failed.id]),
      ).thenAnswer((_) async => (moved: [moved.id], failed: [failed.id]));
      final notifier = container.read(remoteAlbumProvider.notifier);
      await notifier.refresh();

      final movedIds = await notifier.moveTimelineAssets(albumId: album.id, assetIds: [moved.id, failed.id]);

      expect(movedIds, [moved.id]);
      expect(albumInState(album.id).assetCount, 1);
      expect(albumInState(album.id).thumbnailAssetId, moved.id);
    });
  });
}

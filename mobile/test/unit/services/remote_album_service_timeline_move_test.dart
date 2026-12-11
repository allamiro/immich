import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/domain/services/remote_album.service.dart';
import 'package:mocktail/mocktail.dart';
import 'package:openapi/api.dart' show ApiException;

import '../../service.mocks.dart';
import '../mocks.dart';

void main() {
  late RemoteAlbumService sut;
  final mocks = RepositoryMocks();

  const albumId = 'target-album';

  setUpAll(() {
    registerFallbackValue(<String>[]);
  });

  setUp(() {
    sut = RemoteAlbumService(mocks.remoteAlbum, mocks.albumApi, MockForegroundUploadService());
    when(() => mocks.remoteAlbum.moveTimelineAssets(any(), any())).thenAnswer((_) async {});
  });

  tearDown(() {
    mocks.resetAll();
  });

  group('TimelineMoveToAlbum RemoteAlbumService.moveTimelineAssets', () {
    test('adds and archives every asset locally when the server moves all of them', () async {
      when(
        () => mocks.albumApi.moveTimelineAssets(albumId, ['asset-1', 'asset-2']),
      ).thenAnswer((_) async => (moved: ['asset-1', 'asset-2'], failed: <String>[]));

      final movedIds = await sut.moveTimelineAssets(albumId: albumId, assetIds: ['asset-1', 'asset-2']);

      expect(movedIds, ['asset-1', 'asset-2']);
      verify(() => mocks.albumApi.moveTimelineAssets(albumId, ['asset-1', 'asset-2'])).called(1);
      verify(() => mocks.remoteAlbum.moveTimelineAssets(albumId, ['asset-1', 'asset-2'])).called(1);
    });

    test('changes only the assets the server reports as moved', () async {
      when(
        () => mocks.albumApi.moveTimelineAssets(albumId, ['asset-1', 'asset-2', 'asset-3']),
      ).thenAnswer((_) async => (moved: ['asset-2'], failed: ['asset-1', 'asset-3']));

      final movedIds = await sut.moveTimelineAssets(albumId: albumId, assetIds: ['asset-1', 'asset-2', 'asset-3']);

      expect(movedIds, ['asset-2']);
      verify(() => mocks.remoteAlbum.moveTimelineAssets(albumId, ['asset-2'])).called(1);
      verifyNoMoreInteractions(mocks.remoteAlbum);
    });

    test('leaves the local database untouched when the server moves nothing', () async {
      when(
        () => mocks.albumApi.moveTimelineAssets(albumId, ['asset-1']),
      ).thenAnswer((_) async => (moved: <String>[], failed: ['asset-1']));

      final movedIds = await sut.moveTimelineAssets(albumId: albumId, assetIds: ['asset-1']);

      expect(movedIds, isEmpty);
      verifyNever(() => mocks.remoteAlbum.moveTimelineAssets(any(), any()));
    });

    test('leaves the local database untouched when the request fails', () async {
      when(() => mocks.albumApi.moveTimelineAssets(albumId, ['asset-1'])).thenThrow(ApiException(400, 'Bad Request'));

      await expectLater(sut.moveTimelineAssets(albumId: albumId, assetIds: ['asset-1']), throwsA(isA<ApiException>()));

      verifyNever(() => mocks.remoteAlbum.moveTimelineAssets(any(), any()));
    });
  });
}

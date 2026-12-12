import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/data/server/errors.dart';
import 'package:immich_mobile/repositories/album_api_repository.dart';
import 'package:mocktail/mocktail.dart';
import 'package:openapi/api.dart';

class MockAlbumsApi extends Mock implements AlbumsApi {}

BulkIdResponseDto _moved(String id) => BulkIdResponseDto(id: id, success: true);

BulkIdResponseDto _notMoved(String id, BulkIdErrorReason reason) =>
    BulkIdResponseDto(id: id, success: false, error: Optional.present(reason));

void main() {
  late AlbumApiRepository sut;
  late MockAlbumsApi albumsApi;

  const albumId = 'target-album';

  AlbumMoveFromTimelineDto requestFor(List<String> assetIds) => AlbumMoveFromTimelineDto(assetIds: assetIds);

  setUp(() {
    albumsApi = MockAlbumsApi();
    sut = AlbumApiRepository(albumsApi);
  });

  group('TimelineMoveToAlbum AlbumApiRepository.moveTimelineAssets', () {
    test('sends one request to the album with the asset ids', () async {
      when(
        () => albumsApi.moveTimelineAssetsToAlbum(albumId, requestFor(['asset-1', 'asset-2'])),
      ).thenAnswer((_) async => [_moved('asset-1'), _moved('asset-2')]);

      await sut.moveTimelineAssets(albumId, ['asset-1', 'asset-2']);

      verify(() => albumsApi.moveTimelineAssetsToAlbum(albumId, requestFor(['asset-1', 'asset-2']))).called(1);
      verifyNoMoreInteractions(albumsApi);
    });

    test('reports every asset as moved when the server moves all of them', () async {
      when(
        () => albumsApi.moveTimelineAssetsToAlbum(albumId, requestFor(['asset-1', 'asset-2'])),
      ).thenAnswer((_) async => [_moved('asset-1'), _moved('asset-2')]);

      final result = await sut.moveTimelineAssets(albumId, ['asset-1', 'asset-2']);

      expect(result.moved, ['asset-1', 'asset-2']);
      expect(result.failed, isEmpty);
    });

    test('separates moved assets from not found and no permission results', () async {
      when(
        () => albumsApi.moveTimelineAssetsToAlbum(albumId, requestFor(['asset-1', 'asset-2', 'asset-3'])),
      ).thenAnswer(
        (_) async => [
          _notMoved('asset-1', BulkIdErrorReason.noPermission),
          _moved('asset-2'),
          _notMoved('asset-3', BulkIdErrorReason.notFound),
        ],
      );

      final result = await sut.moveTimelineAssets(albumId, ['asset-1', 'asset-2', 'asset-3']);

      expect(result.moved, ['asset-2']);
      expect(result.failed, ['asset-1', 'asset-3']);
    });

    test('propagates the error when the whole request is rejected', () async {
      when(
        () => albumsApi.moveTimelineAssetsToAlbum(albumId, requestFor(['asset-1'])),
      ).thenThrow(ApiException(400, 'Bad Request'));

      await expectLater(
        sut.moveTimelineAssets(albumId, ['asset-1']),
        throwsA(isA<ApiException>().having((error) => error.code, 'code', 400)),
      );
    });

    test('throws when the server sends no response body', () async {
      when(() => albumsApi.moveTimelineAssetsToAlbum(albumId, requestFor(['asset-1']))).thenAnswer((_) async => null);

      await expectLater(sut.moveTimelineAssets(albumId, ['asset-1']), throwsA(isA<NoResponseDtoError>()));
    });
  });
}

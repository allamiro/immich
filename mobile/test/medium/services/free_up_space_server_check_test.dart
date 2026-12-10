import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:immich_mobile/infrastructure/repositories/local_asset.repository.dart';
import 'package:immich_mobile/infrastructure/repositories/settings.repository.dart';
import 'package:immich_mobile/infrastructure/repositories/sync_stream.repository.dart';
import 'package:immich_mobile/providers/cleanup.provider.dart';
import 'package:immich_mobile/repositories/asset_api.repository.dart';
import 'package:immich_mobile/services/cleanup.service.dart';
import 'package:mocktail/mocktail.dart';
import 'package:openapi/api.dart';

import '../../repository.mocks.dart';
import '../repository_context.dart';

class _FakeServer {
  final Map<String, ({String id, bool isTrashed})> assetsByChecksum = {};
  final List<List<String>> checkedChecksums = [];

  Future<http.Response> handle(http.Request request) async {
    if (request.method != 'POST' || request.url.path != '/api/assets/bulk-upload-check') {
      return http.Response('', 404);
    }

    final items = (jsonDecode(request.body) as Map<String, dynamic>)['assets'] as List<dynamic>;
    checkedChecksums.add([for (final item in items) (item as Map<String, dynamic>)['checksum'] as String]);

    final results = [
      for (final item in items.cast<Map<String, dynamic>>())
        if (assetsByChecksum[item['checksum']] case final asset?)
          {
            'id': item['id'],
            'action': 'reject',
            'reason': 'duplicate',
            'assetId': asset.id,
            'isTrashed': asset.isTrashed,
          }
        else
          {'id': item['id'], 'action': 'accept'},
    ];
    return http.Response(jsonEncode({'results': results}), 200, headers: {'content-type': 'application/json'});
  }
}

void main() {
  final cutoffDate = DateTime(2024, 1, 1);
  final takenBeforeCutoff = DateTime(2023, 6, 1);
  const remoteId = '7a3c7f43-58a4-4b8e-9b55-2b0e6f6d2b11';
  const checksum = 'aGVsbG8gd29ybGQgY2hlY2tzdW0hIQ==';

  late MediumRepositoryContext ctx;
  late MockAssetMediaRepository assetMediaRepository;
  late _FakeServer server;
  late CleanupNotifier sut;
  late String userId;
  late String localId;

  Future<void> uploadThenDeleteOnServerWithinDebounce() async {
    final syncStreamRepository = SyncStreamRepository(ctx.db);
    await syncStreamRepository.deleteAssetsV1([SyncAssetDeleteV1(assetId: remoteId)]);
    await syncStreamRepository.updateAssetsV2([
      SyncAssetV2(
        checksum: checksum,
        createdAt: takenBeforeCutoff,
        deletedAt: null,
        duration: null,
        fileCreatedAt: takenBeforeCutoff,
        fileModifiedAt: takenBeforeCutoff,
        height: 100,
        id: remoteId,
        isEdited: false,
        isFavorite: false,
        libraryId: null,
        livePhotoVideoId: null,
        localDateTime: takenBeforeCutoff,
        originalFileName: 'IMG_0001.jpg',
        ownerId: userId,
        stackId: null,
        thumbhash: null,
        type: AssetTypeEnum.IMAGE,
        visibility: AssetVisibility.timeline,
        width: 100,
      ),
    ], debugLabel: 'websocket-batch');
  }

  Future<bool> localOriginalExists() async {
    final row = await (ctx.db.select(ctx.db.localAssetEntity)..where((t) => t.id.equals(localId))).getSingleOrNull();
    return row != null;
  }

  setUpAll(() {
    registerFallbackValue(<String>[]);
  });

  setUp(() async {
    ctx = MediumRepositoryContext();
    await SettingsRepository.ensureInitialized(ctx.db);
    userId = (await ctx.newUser()).id;
    await ctx.newAuthUser(id: userId);
    localId = (await ctx.newLocalAsset(checksum: checksum, createdAt: takenBeforeCutoff)).id;

    assetMediaRepository = MockAssetMediaRepository();
    when(() => assetMediaRepository.deleteAll(any())).thenAnswer((invocation) async {
      return (invocation.positionalArguments.first as List<String>).toList();
    });

    server = _FakeServer();
    final apiClient = ApiClient(basePath: 'https://photos.example.test/api')..client = MockClient(server.handle);
    final cleanupService = CleanupService(
      LocalAssetRepository(ctx.db),
      assetMediaRepository,
      AssetApiRepository(AssetsApi(apiClient), StacksApi(apiClient), TrashApi(apiClient)),
    );

    sut = CleanupNotifier(cleanupService, userId, SettingsRepository.instance);
    sut.setSelectedDate(cutoffDate);
  });

  tearDown(() async {
    sut.dispose();
    await SettingsRepository.reset();
    await ctx.dispose();
  });

  test('a server delete applied before the buffered upload event leaves a stale record that the scan offers', () async {
    await uploadThenDeleteOnServerWithinDebounce();

    await sut.scanAssets();

    expect(sut.state.assetsToDelete.map((asset) => asset.id), [localId]);
  });

  test('keeps the local original of an asset deleted on the server right after upload', () async {
    await uploadThenDeleteOnServerWithinDebounce();
    await sut.scanAssets();

    final result = await sut.deleteAssets();

    expect(server.checkedChecksums, [
      [checksum],
    ]);
    verifyNever(() => assetMediaRepository.deleteAll(any()));
    expect(await localOriginalExists(), isTrue);
    expect(result.deletedCount, 0);
    expect(result.keptCount, 1);
  });

  test('keeps the local original when the server has the asset in its trash', () async {
    await ctx.newRemoteAsset(id: remoteId, checksum: checksum, ownerId: userId, createdAt: takenBeforeCutoff);
    server.assetsByChecksum[checksum] = (id: remoteId, isTrashed: true);
    await sut.scanAssets();

    final result = await sut.deleteAssets();

    verifyNever(() => assetMediaRepository.deleteAll(any()));
    expect(await localOriginalExists(), isTrue);
    expect(result.keptCount, 1);
  });

  test('removes the local original when the server confirms its copy', () async {
    await ctx.newRemoteAsset(id: remoteId, checksum: checksum, ownerId: userId, createdAt: takenBeforeCutoff);
    server.assetsByChecksum[checksum] = (id: remoteId, isTrashed: false);
    await sut.scanAssets();

    final result = await sut.deleteAssets();

    verify(() => assetMediaRepository.deleteAll([localId])).called(1);
    expect(await localOriginalExists(), isFalse);
    expect(result.deletedCount, 1);
    expect(result.keptCount, 0);
  });
}

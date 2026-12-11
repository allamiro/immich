import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/extensions/platform_extensions.dart';
import 'package:immich_mobile/services/cleanup.service.dart';
import 'package:mocktail/mocktail.dart';

import '../infrastructure/repository.mock.dart';
import '../repository.mocks.dart';
import '../unit/factories/local_asset_factory.dart';
import '../unit/factories/remote_asset_factory.dart';

LocalAsset _localAsset(String id, String? checksum) => LocalAssetFactory.create(id: id).copyWith(checksum: checksum);

void main() {
  late CleanupService sut;

  late MockLocalAssetRepository localAssetRepository;
  late MockAssetMediaRepository assetMediaRepository;
  late MockAssetChecksumApiRepository assetChecksumApiRepository;

  setUp(() {
    localAssetRepository = MockLocalAssetRepository();
    assetMediaRepository = MockAssetMediaRepository();
    assetChecksumApiRepository = MockAssetChecksumApiRepository();
    sut = CleanupService(localAssetRepository, assetMediaRepository, assetChecksumApiRepository);

    when(() => assetMediaRepository.deleteAll(any())).thenAnswer((invocation) async {
      return (invocation.positionalArguments.first as List<String>).toList();
    });
    when(() => localAssetRepository.deleteAssets(any())).thenAnswer((_) async {});
  });

  group('CleanupService.deleteLocalAssets', () {
    test('returns 0 and does nothing for empty input', () async {
      final result = await sut.deleteLocalAssets([]);

      expect(result, 0);
      verifyNever(() => assetMediaRepository.deleteAll(any()));
      verifyNever(() => localAssetRepository.deleteAssets(any()));
    });

    test('deletes in a single batch when under limit', () async {
      final ids = List.generate(999, (i) => 'asset-$i');

      when(() => assetMediaRepository.deleteAll(any())).thenAnswer((invocation) async {
        return (invocation.positionalArguments.first as List<String>).toList();
      });
      when(() => localAssetRepository.deleteAssets(any())).thenAnswer((_) async {});

      final result = await sut.deleteLocalAssets(ids);

      expect(result, ids.length);
      verify(() => assetMediaRepository.deleteAll(ids)).called(1);
      verify(() => localAssetRepository.deleteAssets(ids)).called(1);
    });

    test('deletes in platform-specific batches when over limit', () async {
      final batchSize = CurrentPlatform.isAndroid ? 2000 : 10000;
      final ids = List.generate(batchSize * 2 + 501, (i) => 'asset-$i');
      final capturedBatches = <List<String>>[];

      when(() => assetMediaRepository.deleteAll(any())).thenAnswer((invocation) async {
        final batch = (invocation.positionalArguments.first as List<String>).toList();
        capturedBatches.add(batch);
        return batch;
      });
      when(() => localAssetRepository.deleteAssets(any())).thenAnswer((_) async {});

      final result = await sut.deleteLocalAssets(ids);

      expect(result, ids.length);
      expect(capturedBatches.length, 3);
      expect(capturedBatches[0].length, batchSize);
      expect(capturedBatches[1].length, batchSize);
      expect(capturedBatches[2].length, 501);
      expect(capturedBatches[0].first, 'asset-0');
      expect(capturedBatches[0].last, 'asset-${batchSize - 1}');
      expect(capturedBatches[1].first, 'asset-$batchSize');
      expect(capturedBatches[1].last, 'asset-${batchSize * 2 - 1}');
      expect(capturedBatches[2].first, 'asset-${batchSize * 2}');
      expect(capturedBatches[2].last, 'asset-${batchSize * 2 + 500}');
      verify(() => localAssetRepository.deleteAssets(any())).called(3);
    });
  });

  group('CleanupService.deleteBackedUpLocalAssets', () {
    test('removes only the assets whose checksum the server still holds', () async {
      final onServer = _localAsset('on-server', 'checksum-on-server');
      final deletedOnServer = _localAsset('deleted-on-server', 'checksum-deleted-on-server');
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenAnswer((_) async => {'checksum-on-server'});

      final result = await sut.deleteBackedUpLocalAssets([onServer, deletedOnServer]);

      expect(result.deletedCount, 1);
      expect(result.unconfirmedCount, 1);
      verify(
        () => assetChecksumApiRepository.getStoredChecksums(['checksum-on-server', 'checksum-deleted-on-server']),
      ).called(1);
      verify(() => assetMediaRepository.deleteAll(['on-server'])).called(1);
      verify(() => localAssetRepository.deleteAssets(['on-server'])).called(1);
    });

    test('keeps every asset when the server confirms none of them', () async {
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenAnswer((_) async => {});

      final result = await sut.deleteBackedUpLocalAssets([
        _localAsset('a', 'checksum-a'),
        _localAsset('b', 'checksum-b'),
      ]);

      expect(result.deletedCount, 0);
      expect(result.unconfirmedCount, 2);
      verifyNever(() => assetMediaRepository.deleteAll(any()));
      verifyNever(() => localAssetRepository.deleteAssets(any()));
    });

    test('keeps every asset when the server cannot be reached', () async {
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenThrow(Exception('offline'));

      final result = await sut.deleteBackedUpLocalAssets([_localAsset('a', 'checksum-a')]);

      expect(result.deletedCount, 0);
      expect(result.unconfirmedCount, 1);
      verifyNever(() => assetMediaRepository.deleteAll(any()));
    });

    test('keeps an asset without a checksum', () async {
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenAnswer((_) async => {'checksum-a'});

      final result = await sut.deleteBackedUpLocalAssets([_localAsset('a', 'checksum-a'), _localAsset('b', null)]);

      expect(result.deletedCount, 1);
      expect(result.unconfirmedCount, 1);
      verify(() => assetChecksumApiRepository.getStoredChecksums(['checksum-a'])).called(1);
      verify(() => assetMediaRepository.deleteAll(['a'])).called(1);
    });

    test('removes the device copy of a merged remote asset by its local id', () async {
      final merged = RemoteAssetFactory.create(id: 'remote', localId: 'local');
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenAnswer((_) async => {merged.checksum!});

      final result = await sut.deleteBackedUpLocalAssets([merged]);

      expect(result.deletedCount, 1);
      expect(result.unconfirmedCount, 0);
      verify(() => assetMediaRepository.deleteAll(['local'])).called(1);
    });

    test('keeps a remote asset that has no device copy', () async {
      final remoteOnly = RemoteAssetFactory.create(id: 'remote');
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenAnswer((_) async => {remoteOnly.checksum!});

      final result = await sut.deleteBackedUpLocalAssets([remoteOnly]);

      expect(result.deletedCount, 0);
      expect(result.unconfirmedCount, 1);
      verifyNever(() => assetMediaRepository.deleteAll(any()));
    });

    test('asks the server in batches of 1000 and keeps the assets of a failed batch', () async {
      final assets = List.generate(2500, (i) => _localAsset('asset-$i', 'checksum-$i'));
      final requested = <List<String>>[];
      when(() => assetChecksumApiRepository.getStoredChecksums(any())).thenAnswer((invocation) async {
        final checksums = (invocation.positionalArguments.first as List<String>).toList();
        requested.add(checksums);
        if (requested.length == 2) {
          throw Exception('timeout');
        }
        return checksums.toSet();
      });

      final result = await sut.deleteBackedUpLocalAssets(assets);

      expect(requested.map((batch) => batch.length), [1000, 1000, 500]);
      expect(result.deletedCount, 1500);
      expect(result.unconfirmedCount, 1000);
      final deleted = verify(() => assetMediaRepository.deleteAll(captureAny())).captured.single as List<String>;
      expect(deleted, [...List.generate(1000, (i) => 'asset-$i'), ...List.generate(500, (i) => 'asset-${2000 + i}')]);
    });

    test('does nothing for an empty list', () async {
      final result = await sut.deleteBackedUpLocalAssets([]);

      expect(result.deletedCount, 0);
      expect(result.unconfirmedCount, 0);
      verifyNever(() => assetChecksumApiRepository.getStoredChecksums(any()));
      verifyNever(() => assetMediaRepository.deleteAll(any()));
    });
  });
}

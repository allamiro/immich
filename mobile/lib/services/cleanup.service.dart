import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/constants/enums.dart';
import 'package:immich_mobile/data/server/asset_checksum.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/extensions/platform_extensions.dart';
import 'package:immich_mobile/infrastructure/repositories/local_asset.repository.dart';
import 'package:immich_mobile/providers/infrastructure/db.provider.dart';
import 'package:immich_mobile/repositories/asset_media.repository.dart';
import 'package:logging/logging.dart';

final cleanupServiceProvider = Provider<CleanupService>((ref) {
  return CleanupService(
    ref.watch(driftProvider).localAssetRepository,
    ref.watch(assetMediaRepositoryProvider),
    ref.watch(assetChecksumApiRepositoryProvider),
  );
});

class CleanupResult {
  final int deletedCount;
  final int unconfirmedCount;

  const CleanupResult({required this.deletedCount, required this.unconfirmedCount});
}

class CleanupService {
  static final int _deleteBatchSize = CurrentPlatform.isAndroid ? 2000 : 10000;
  static const int _serverCheckBatchSize = 1000;
  static final Logger _logger = Logger('CleanupService');

  final LocalAssetRepository _localAssetRepository;
  final AssetMediaRepository _assetMediaRepository;
  final AssetChecksumApiRepository _assetChecksumApiRepository;

  const CleanupService(this._localAssetRepository, this._assetMediaRepository, this._assetChecksumApiRepository);

  Future<RemovalCandidatesResult> getRemovalCandidates(
    String userId,
    DateTime cutoffDate, {
    AssetKeepType keepMediaType = AssetKeepType.none,
    bool keepFavorites = true,
    Set<String> keepAlbumIds = const {},
  }) {
    return _localAssetRepository.getRemovalCandidates(
      userId,
      cutoffDate,
      keepMediaType: keepMediaType,
      keepFavorites: keepFavorites,
      keepAlbumIds: keepAlbumIds,
    );
  }

  Future<CleanupResult> deleteBackedUpLocalAssets(List<BaseAsset> assets) async {
    if (assets.isEmpty) {
      return const CleanupResult(deletedCount: 0, unconfirmedCount: 0);
    }

    final confirmedIds = await _idsConfirmedOnServer(assets);
    final deletedCount = await deleteLocalAssets(confirmedIds);
    final unconfirmedCount = assets.length - confirmedIds.length;
    if (unconfirmedCount > 0) {
      _logger.warning('Kept $unconfirmedCount local assets because the server did not confirm a copy');
    }

    return CleanupResult(deletedCount: deletedCount, unconfirmedCount: unconfirmedCount);
  }

  Future<List<String>> _idsConfirmedOnServer(List<BaseAsset> assets) async {
    final checksums = assets.map((asset) => asset.checksum).nonNulls.toSet().toList();
    final checksumsOnServer = <String>{};

    for (int index = 0; index < checksums.length; index += _serverCheckBatchSize) {
      final end = index + _serverCheckBatchSize < checksums.length ? index + _serverCheckBatchSize : checksums.length;
      try {
        checksumsOnServer.addAll(await _assetChecksumApiRepository.getStoredChecksums(checksums.sublist(index, end)));
      } catch (error, stackTrace) {
        _logger.warning('Could not confirm server copies before removing local assets', error, stackTrace);
      }
    }

    return [
      for (final asset in assets)
        if (asset.localId case final localId? when checksumsOnServer.contains(asset.checksum)) localId,
    ];
  }

  Future<int> deleteLocalAssets(List<String> localIds) async {
    if (localIds.isEmpty) {
      return 0;
    }

    int deletedCount = 0;

    for (int index = 0; index < localIds.length; index += _deleteBatchSize) {
      final end = index + _deleteBatchSize < localIds.length ? index + _deleteBatchSize : localIds.length;
      final batch = localIds.sublist(index, end);

      final deletedIds = await _assetMediaRepository.deleteAll(batch);
      if (deletedIds.isNotEmpty) {
        await _localAssetRepository.deleteAssets(deletedIds);
        deletedCount += deletedIds.length;
      }
    }

    return deletedCount;
  }

  /// Returns album IDs that should be kept by default (e.g., messaging app albums)
  Set<String> getDefaultKeepAlbumIds(List<(String id, String name)> albums) {
    const messagingApps = ['whatsapp', 'telegram', 'signal', 'messenger', 'viber', 'wechat', 'line'];

    final toKeep = <String>{};
    for (final (id, name) in albums) {
      final albumName = name.toLowerCase();
      if (messagingApps.any((app) => albumName.contains(app))) {
        toKeep.add(id);
      }
    }
    return toKeep;
  }
}

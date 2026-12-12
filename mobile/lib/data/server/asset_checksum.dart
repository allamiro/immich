import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/data/server/api_repository.dart';
import 'package:immich_mobile/providers/api.provider.dart';
import 'package:openapi/api.dart';

final assetChecksumApiRepositoryProvider = Provider(
  (ref) => AssetChecksumApiRepository(ref.watch(apiServiceProvider).assetsApi),
);

class AssetChecksumApiRepository extends ApiRepository {
  final AssetsApi _api;

  const AssetChecksumApiRepository(this._api);

  Future<Set<String>> getStoredChecksums(List<String> checksums) async {
    final response = await checkNull(
      _api.checkBulkUpload(
        AssetBulkUploadCheckDto(
          assets: [for (final checksum in checksums) AssetBulkUploadCheckItem(id: checksum, checksum: checksum)],
        ),
      ),
    );

    return {
      for (final result in response.results)
        if (result.action == AssetUploadAction.reject &&
            result.reason.orElse(null) == AssetRejectReason.duplicate &&
            result.isTrashed.orElse(null) == false)
          result.id,
    };
  }
}

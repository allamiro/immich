import 'dart:async';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/data/server/fork_map_file.dart';
import 'package:immich_mobile/domain/models/store.model.dart';
import 'package:immich_mobile/domain/utils/fork_map_style.dart';
import 'package:immich_mobile/entities/store.entity.dart';
import 'package:immich_mobile/infrastructure/repositories/settings.repository.dart';
import 'package:maplibre_gl/maplibre_gl.dart' show setHttpHeaders;

final forkServerEndpointProvider = Provider<String Function()>((_) => _connectedServerEndpoint);

String _connectedServerEndpoint() => Store.get(StoreKey.serverEndpoint);

final forkServerHeadersProvider = Provider<Map<String, String> Function()>((_) => _connectedServerHeaders);

Map<String, String> _connectedServerHeaders() => SettingsRepository.instance.appConfig.network.customHeaders;

final forkMapRequestHeadersProvider = Provider<Future<void> Function(Map<String, String> headers)>(
  (_) => setHttpHeaders,
);

typedef ForkMapStyleLoad = AsyncValue<String> Function(String style, void Function(AsyncValue<String> loaded) onLoaded);

ForkMapStyleLoad forkMapStyleLoader(Ref ref) {
  final read = readingEachFileOnce(ref.read(forkMapFileApiRepositoryProvider).read);
  final serverEndpoint = ref.read(forkServerEndpointProvider);
  final serverHeaders = ref.read(forkServerHeadersProvider);
  final setMapRequestHeaders = ref.read(forkMapRequestHeadersProvider);
  var isActive = true;
  ref.onDispose(() => isActive = false);

  return (style, onLoaded) {
    if (!isServedByServer(style)) {
      return AsyncData(style);
    }

    final headers = serverHeaders();
    if (headers.isNotEmpty) {
      unawaited(setMapRequestHeaders(headers));
    }

    var hasFailed = false;

    void load() {
      hasFailed = false;
      unawaited(
        AsyncValue.guard(() => loadServerMapStyle(style: style, serverEndpoint: serverEndpoint(), read: read)).then((
          loaded,
        ) {
          hasFailed = loaded.hasError;
          if (isActive) {
            onLoaded(loaded);
          }
        }),
      );
    }

    ref.onResume(() {
      if (!hasFailed) {
        return;
      }
      scheduleMicrotask(() {
        if (isActive) {
          onLoaded(const AsyncLoading());
        }
      });
      load();
    });

    load();
    return const AsyncLoading();
  };
}

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/store.model.dart';
import 'package:immich_mobile/entities/store.entity.dart';
import 'package:immich_mobile/fork/map/server_map_style.dart';
import 'package:immich_mobile/infrastructure/repositories/network.repository.dart';

Future<String> readFromServer(Uri uri) async {
  final response = await NetworkRepository.client.get(uri);
  if (response.statusCode != HttpStatus.ok) {
    throw HttpException('The server answered ${response.statusCode}', uri: uri);
  }

  return utf8.decode(response.bodyBytes);
}

ServerFileReader readingEachFileOnce(ServerFileReader read) {
  final pending = <Uri, Future<String>>{};
  return (uri) => pending.putIfAbsent(uri, () => read(uri));
}

AsyncValue<String> mapStyleValue(
  String style, {
  required Ref ref,
  required ServerFileReader read,
  required void Function(AsyncValue<String> loaded) onLoaded,
  String Function() serverEndpoint = currentServerEndpoint,
}) {
  if (!isServedByServer(style)) {
    return AsyncData(style);
  }

  var isActive = true;
  ref.onDispose(() => isActive = false);

  unawaited(
    AsyncValue.guard(() => loadServerMapStyle(style: style, serverEndpoint: serverEndpoint(), read: read)).then((
      loaded,
    ) {
      if (isActive) {
        onLoaded(loaded);
      }
    }),
  );

  return const AsyncLoading();
}

String currentServerEndpoint() => Store.get(StoreKey.serverEndpoint);

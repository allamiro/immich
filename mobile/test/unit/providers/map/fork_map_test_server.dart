import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:immich_mobile/data/server/fork_map_file.dart';
import 'package:immich_mobile/providers/map/fork_map_style.provider.dart';

const forkTestOrigin = 'https://photos.example.com';

Map<String, Object?> forkTestStyle(String data) => {
  'version': 8,
  'sources': {
    'countries': {'type': 'geojson', 'data': data},
  },
  'layers': <Object?>[],
};

const forkTestCountries = {'type': 'FeatureCollection', 'features': <Object?>[]};

class ForkMapTestServer {
  final Map<String, Object?> files;
  final requests = <Uri>[];
  var isReachable = true;
  Completer<void>? held;

  ForkMapTestServer([Map<String, Object?>? files])
    : files =
          files ??
          {
            '/fork/map/light.json': forkTestStyle('/fork/map/countries.json'),
            '/fork/map/dark.json': forkTestStyle('/fork/map/countries.json'),
            '/fork/map/countries.json': forkTestCountries,
          };

  late final http.Client client = MockClient((request) async {
    requests.add(request.url);
    await held?.future;
    if (!isReachable) {
      throw http.ClientException('Connection refused', request.url);
    }

    final path = request.url.path;
    if (request.url.origin != forkTestOrigin || !files.containsKey(path)) {
      return http.Response('', HttpStatus.notFound);
    }
    return http.Response(jsonEncode(files[path]), HttpStatus.ok);
  });

  Map<String, String> headers = const {};
  final headerChanges = StreamController<Map<String, String>>.broadcast();
  final mapRequestHeaders = <Map<String, String>>[];

  Future<void> close() => headerChanges.close();

  List<Override> get overrides => [
    forkMapFileApiRepositoryProvider.overrideWithValue(ForkMapFileApiRepository(() => client)),
    forkServerEndpointProvider.overrideWithValue(() => '$forkTestOrigin/api'),
    forkServerHeadersProvider.overrideWithValue(() => headers),
    forkServerHeaderChangesProvider.overrideWithValue(() => headerChanges.stream),
    forkMapRequestHeadersProvider.overrideWithValue((headers) async => mapRequestHeaders.add(headers)),
  ];

  List<String> get requestedPaths => requests.map((uri) => uri.path).toList();
}

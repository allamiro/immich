import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/fork/map/server_map_style_loader.dart';

const _emptyStyle = {'version': 8, 'sources': <String, Object?>{}, 'layers': <Object?>[]};

String _endpoint() => 'https://photos.example.com/api';

class _Probe {
  final loaded = <AsyncValue<String>>[];
  final requests = <Uri>[];
  final answer = Completer<String>();

  Future<String> read(Uri uri) {
    requests.add(uri);
    return answer.future;
  }
}

AsyncValue<String> _valueFor(String style, ProviderContainer container, _Probe probe) => container.read(
  Provider(
    (ref) => mapStyleValue(style, ref: ref, read: probe.read, onLoaded: probe.loaded.add, serverEndpoint: _endpoint),
  ),
);

void main() {
  group('mapStyleValue', () {
    late ProviderContainer container;
    late _Probe probe;

    setUp(() {
      container = ProviderContainer();
      probe = _Probe();
    });

    test('hands a style URL on another host to the map unchanged and reads nothing', () {
      const url = 'https://tiles.immich.cloud/v1/style/light.json';

      expect(_valueFor(url, container, probe), const AsyncData(url));
      expect(probe.requests, isEmpty);
      container.dispose();
    });

    test('loads a style of the server and reports it once it is complete', () async {
      final value = _valueFor('/fork/map/light.json', container, probe);

      expect(value, const AsyncLoading<String>());
      expect(probe.requests.map((uri) => uri.toString()), ['https://photos.example.com/fork/map/light.json']);

      probe.answer.complete(jsonEncode(_emptyStyle));
      await pumpEventQueue();

      expect(probe.loaded, [AsyncData(jsonEncode(_emptyStyle))]);
      container.dispose();
    });

    test('reports an error when the server cannot be read', () async {
      _valueFor('/fork/map/light.json', container, probe);

      probe.answer.completeError(StateError('offline'));
      await pumpEventQueue();

      expect(probe.loaded.single.hasError, isTrue);
      expect(probe.loaded.single.error, isStateError);
      container.dispose();
    });

    test('reports nothing after the map state is gone', () async {
      _valueFor('/fork/map/light.json', container, probe);
      container.dispose();

      probe.answer.complete(jsonEncode(_emptyStyle));
      await pumpEventQueue();

      expect(probe.loaded, isEmpty);
    });
  });

  group('readingEachFileOnce', () {
    test('asks the server once for a file that the light and the dark style share', () async {
      final requests = <Uri>[];
      final read = readingEachFileOnce((uri) async {
        requests.add(uri);
        return 'content of ${uri.path}';
      });
      final countries = Uri.parse('https://photos.example.com/fork/map/countries.json');
      final places = Uri.parse('https://photos.example.com/fork/map/places.json');

      final contents = await Future.wait([read(countries), read(countries), read(places)]);

      expect(contents, [
        'content of /fork/map/countries.json',
        'content of /fork/map/countries.json',
        'content of /fork/map/places.json',
      ]);
      expect(requests, [countries, places]);
    });
  });
}

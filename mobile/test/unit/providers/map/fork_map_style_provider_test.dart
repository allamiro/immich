import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/providers/map/fork_map_style.provider.dart';

import 'fork_map_test_server.dart';

AsyncValue<String> _valueFor(String style, ProviderContainer container, List<AsyncValue<String>> loaded) =>
    container.read(Provider((ref) => forkMapStyleLoader(ref, [style])(style, loaded.add)));

void main() {
  late ForkMapTestServer server;
  late ProviderContainer container;
  late List<AsyncValue<String>> loaded;

  tearDown(() => server.close());

  setUp(() {
    server = ForkMapTestServer();
    container = ProviderContainer(overrides: server.overrides);
    loaded = [];
  });

  test('hands a style URL on another host to the map unchanged and reads nothing', () {
    const url = 'https://tiles.immich.cloud/v1/style/light.json';

    expect(_valueFor(url, container, loaded), const AsyncData(url));
    expect(server.requests, isEmpty);
    container.dispose();
  });

  test('loads a style of the connected server and reports it once it is complete', () async {
    final value = _valueFor('/fork/map/light.json', container, loaded);

    expect(value, const AsyncLoading<String>());

    await pumpEventQueue();

    expect(server.requests.map((uri) => uri.origin).toSet(), {forkTestOrigin});
    expect(server.requestedPaths, ['/fork/map/light.json', '/fork/map/countries.json']);
    expect(loaded, hasLength(1));
    final style = jsonDecode(loaded.single.requireValue) as Map<String, dynamic>;
    expect(
      ((style['sources'] as Map<String, dynamic>)['countries'] as Map<String, dynamic>)['data'],
      forkTestCountries,
    );
    container.dispose();
  });

  test('reports an error when the server cannot be reached', () async {
    server.isReachable = false;

    _valueFor('/fork/map/light.json', container, loaded);
    await pumpEventQueue();

    expect(loaded.single.hasError, isTrue);
    expect(loaded.single.hasValue, isFalse);
    container.dispose();
  });

  test('reports nothing after the map state is gone', () async {
    server.held = Completer<void>();

    _valueFor('/fork/map/light.json', container, loaded);
    container.dispose();

    server.held!.complete();
    await pumpEventQueue();

    expect(loaded, isEmpty);
  });

  void loadStyles(List<String> styles) => container.read(
    Provider((ref) {
      final load = forkMapStyleLoader(ref, styles);
      for (final style in styles) {
        load(style, loaded.add);
      }
    }),
  );

  test('gives the map the custom headers when every style comes from the connected server', () {
    server.headers = const {'X-Proxy-Auth': 'secret'};

    loadStyles(['/fork/map/light.json', '/fork/map/dark.json']);

    expect(server.mapRequestHeaders, [
      {'X-Proxy-Auth': 'secret'},
    ]);
    container.dispose();
  });

  test('keeps the custom headers from the map when one style is on another host', () {
    server.headers = const {'X-Proxy-Auth': 'secret'};

    loadStyles(['/fork/map/light.json', 'https://tiles.example.org/dark.json']);

    expect(server.mapRequestHeaders, [<String, String>{}]);
    container.dispose();
  });

  test('keeps the custom headers from the map when every style is on another host', () {
    server.headers = const {'X-Proxy-Auth': 'secret'};

    loadStyles(['https://tiles.example.org/light.json', 'https://tiles.example.org/dark.json']);

    expect(server.mapRequestHeaders, [<String, String>{}]);
    container.dispose();
  });

  test('follows the custom headers when they change while a map is open', () async {
    server.headers = const {'X-Proxy-Auth': 'first'};
    loadStyles(['/fork/map/light.json', '/fork/map/dark.json']);

    server.headerChanges.add(const {'X-Proxy-Auth': 'second'});
    await pumpEventQueue();
    server.headerChanges.add(const {});
    await pumpEventQueue();

    expect(server.mapRequestHeaders, [
      {'X-Proxy-Auth': 'first'},
      {'X-Proxy-Auth': 'second'},
      <String, String>{},
    ]);
    container.dispose();
  });

  test('keeps changed custom headers from the map when a style is on another host', () async {
    server.headers = const {'X-Proxy-Auth': 'first'};
    loadStyles(['/fork/map/light.json', 'https://tiles.example.org/dark.json']);

    server.headerChanges.add(const {'X-Proxy-Auth': 'second'});
    await pumpEventQueue();

    expect(server.mapRequestHeaders, [<String, String>{}]);
    container.dispose();
  });

  test('stops following header changes once the map state is gone', () async {
    server.headers = const {'X-Proxy-Auth': 'first'};
    loadStyles(['/fork/map/light.json', '/fork/map/dark.json']);
    container.dispose();

    server.headerChanges.add(const {'X-Proxy-Auth': 'second'});
    await pumpEventQueue();

    expect(server.mapRequestHeaders, [
      {'X-Proxy-Auth': 'first'},
    ]);
  });

  test('takes the custom headers back before the map gets a server style that loads from another host', () async {
    server.files['/fork/map/light.json'] = {
      ...forkTestStyle('/fork/map/countries.json'),
      'glyphs': 'https://fonts.example.org/{fontstack}/{range}.pbf',
    };
    server.headers = const {'X-Proxy-Auth': 'secret'};

    loadStyles(['/fork/map/light.json', '/fork/map/dark.json']);
    await pumpEventQueue();

    expect(server.mapRequestHeaders, [
      {'X-Proxy-Auth': 'secret'},
      <String, String>{},
    ]);
    expect(loaded.where((style) => style.hasValue), hasLength(2));
    container.dispose();
  });
}

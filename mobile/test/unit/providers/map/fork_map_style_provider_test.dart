import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/providers/map/fork_map_style.provider.dart';

import 'fork_map_test_server.dart';

AsyncValue<String> _valueFor(String style, ProviderContainer container, List<AsyncValue<String>> loaded) =>
    container.read(Provider((ref) => forkMapStyleLoader(ref)(style, loaded.add)));

void main() {
  late ForkMapTestServer server;
  late ProviderContainer container;
  late List<AsyncValue<String>> loaded;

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

  test('gives the map the custom headers for the built-in style it loads from the connected server', () {
    server.headers = const {'X-Proxy-Auth': 'secret'};

    _valueFor('/fork/map/light.json', container, loaded);

    expect(server.mapRequestHeaders, [
      {'X-Proxy-Auth': 'secret'},
    ]);
    container.dispose();
  });

  test('keeps the custom headers away from a style on another host', () {
    server.headers = const {'X-Proxy-Auth': 'secret'};

    _valueFor('https://tiles.example.org/style.json', container, loaded);

    expect(server.mapRequestHeaders, isEmpty);
    container.dispose();
  });

  test('leaves the map request headers alone when there are no custom headers', () {
    _valueFor('/fork/map/light.json', container, loaded);

    expect(server.mapRequestHeaders, isEmpty);
    container.dispose();
  });
}

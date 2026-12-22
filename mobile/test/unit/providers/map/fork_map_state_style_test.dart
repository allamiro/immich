import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/models/map/map_state.model.dart';
import 'package:immich_mobile/models/server_info/server_config.model.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/map/map_state.provider.dart';
import 'package:immich_mobile/providers/server_info.provider.dart';
import 'package:mocktail/mocktail.dart';

import '../../../service.mocks.dart';
import 'fork_map_test_server.dart';

const _customLight = 'https://tiles.example.org/styles/light/style.json';
const _customDark = 'https://tiles.example.org/styles/dark/style.json';

ProviderSubscription<MapState> _openMap(ProviderContainer container) =>
    container.listen(mapStateNotifierProvider, (_, _) {});

Widget _mapWidget(ProviderContainer container) => UncontrolledProviderScope(
  container: container,
  child: Consumer(
    builder: (_, ref, _) {
      final style = ref.watch(mapStateNotifierProvider.select((state) => state.lightStyleFetched));
      final shown = style.isLoading
          ? 'loading'
          : style.hasError
          ? 'error'
          : 'map';
      return Text(shown, textDirection: TextDirection.ltr);
    },
  ),
);

void main() {
  late MockServerInfoService serverInfoService;
  late ForkMapTestServer server;
  late ProviderContainer container;

  tearDown(() => server.close());

  setUp(() {
    serverInfoService = MockServerInfoService();
    server = ForkMapTestServer();
    container = ProviderContainer(
      overrides: [
        serverInfoProvider.overrideWith((_) => ServerInfoNotifier(serverInfoService)),
        appConfigProvider.overrideWithValue(defaultConfig),
        ...server.overrides,
      ],
    );
    addTearDown(container.dispose);
  });

  test('a custom style URL of the server config goes to the map as it is', () async {
    when(() => serverInfoService.getServerConfig()).thenAnswer(
      (_) async => const ServerConfig(
        trashDays: 30,
        oauthButtonText: '',
        externalDomain: '',
        mapLightStyleUrl: _customLight,
        mapDarkStyleUrl: _customDark,
      ),
    );
    await container.read(serverInfoProvider.notifier).getServerConfig();

    final state = container.read(mapStateNotifierProvider);

    expect(state.lightStyleFetched, const AsyncData(_customLight));
    expect(state.darkStyleFetched, const AsyncData(_customDark));
    expect(server.requests, isEmpty);
  });

  test('before the server config arrives the map loads the built-in style from the connected server only', () async {
    final state = container.read(mapStateNotifierProvider);

    expect(state.lightStyleFetched, const AsyncLoading<String>());
    expect(state.darkStyleFetched, const AsyncLoading<String>());

    await pumpEventQueue();
    final settled = container.read(mapStateNotifierProvider);

    expect(settled.lightStyleFetched.hasValue, isTrue);
    expect(settled.darkStyleFetched.hasValue, isTrue);
    expect(server.requests.map((uri) => uri.origin).toSet(), {forkTestOrigin});
    expect(
      server.requestedPaths,
      unorderedEquals(['/fork/map/light.json', '/fork/map/dark.json', '/fork/map/countries.json']),
    );
  });

  group('after the built-in style failed to load', () {
    setUp(() async {
      server.isReachable = false;
      _openMap(container).close();
      await pumpEventQueue();
      expect(container.read(mapStateNotifierProvider).lightStyleFetched.hasError, isTrue);
      expect(container.read(mapStateNotifierProvider).darkStyleFetched.hasError, isTrue);
      server.requests.clear();
    });

    test('the next map that opens loads it again without restarting the app', () async {
      server.isReachable = true;

      final map = _openMap(container);
      await pumpEventQueue();
      final state = container.read(mapStateNotifierProvider);

      expect(state.lightStyleFetched.hasValue, isTrue);
      expect(state.darkStyleFetched.hasValue, isTrue);
      expect(
        server.requestedPaths,
        unorderedEquals(['/fork/map/light.json', '/fork/map/dark.json', '/fork/map/countries.json']),
      );
      map.close();
    });

    test('the map shows that it is loading again while the server is asked', () async {
      server.isReachable = true;
      server.held = Completer<void>();

      final map = _openMap(container);
      await pumpEventQueue();

      expect(container.read(mapStateNotifierProvider).lightStyleFetched, const AsyncLoading<String>());

      server.held!.complete();
      await pumpEventQueue();

      expect(container.read(mapStateNotifierProvider).lightStyleFetched.hasValue, isTrue);
      map.close();
    });

    test('a map that stays open does not ask the server again and again', () async {
      final map = _openMap(container);
      await pumpEventQueue();
      final requestsOfOpening = server.requests.length;

      final secondView = _openMap(container);
      await pumpEventQueue();

      expect(requestsOfOpening, greaterThan(0));
      expect(server.requests, hasLength(requestsOfOpening));
      expect(container.read(mapStateNotifierProvider).lightStyleFetched.hasError, isTrue);
      secondView.close();
      map.close();
    });

    test('a map opened while the server is still away shows the error again and a later map recovers', () async {
      _openMap(container).close();
      await pumpEventQueue();

      expect(container.read(mapStateNotifierProvider).lightStyleFetched.hasError, isTrue);

      server.isReachable = true;
      final map = _openMap(container);
      await pumpEventQueue();

      expect(container.read(mapStateNotifierProvider).lightStyleFetched.hasValue, isTrue);
      map.close();
    });
  });

  testWidgets('a map widget opened after a failed load shows the built-in style', (tester) async {
    server.isReachable = false;
    await tester.pumpWidget(_mapWidget(container));
    await tester.pumpAndSettle();

    expect(find.text('error'), findsOneWidget);

    await tester.pumpWidget(const SizedBox());
    server.isReachable = true;
    server.held = Completer<void>();
    await tester.pumpWidget(_mapWidget(container));
    await tester.pump();

    expect(find.text('loading'), findsOneWidget);

    server.held!.complete();
    await tester.pumpAndSettle();

    expect(find.text('map'), findsOneWidget);
  });

  test('a style that loaded is not asked for again when a map opens again', () async {
    _openMap(container).close();
    await pumpEventQueue();
    server.requests.clear();

    final map = _openMap(container);
    await pumpEventQueue();

    expect(container.read(mapStateNotifierProvider).lightStyleFetched.hasValue, isTrue);
    expect(server.requests, isEmpty);
    map.close();
  });
}

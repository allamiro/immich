import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/models/server_info/server_config.model.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/map/map_state.provider.dart';
import 'package:immich_mobile/providers/server_info.provider.dart';
import 'package:mocktail/mocktail.dart';

import '../../../service.mocks.dart';
import 'fork_map_test_server.dart';

const _customLight = 'https://tiles.example.org/styles/light/style.json';
const _customDark = 'https://tiles.example.org/styles/dark/style.json';

void main() {
  late MockServerInfoService serverInfoService;
  late ForkMapTestServer server;
  late ProviderContainer container;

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
}

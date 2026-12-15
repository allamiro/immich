import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/models/server_info/server_config.model.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/map/map_state.provider.dart';
import 'package:immich_mobile/providers/server_info.provider.dart';
import 'package:mocktail/mocktail.dart';

import '../../service.mocks.dart';

const _customLight = 'https://tiles.example.org/styles/light/style.json';
const _customDark = 'https://tiles.example.org/styles/dark/style.json';

void main() {
  late MockServerInfoService serverInfoService;
  late ProviderContainer container;

  setUp(() {
    serverInfoService = MockServerInfoService();
    container = ProviderContainer(
      overrides: [
        serverInfoProvider.overrideWith((_) => ServerInfoNotifier(serverInfoService)),
        appConfigProvider.overrideWithValue(defaultConfig),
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
  });

  test('before the server config arrives the map waits for the connected server and names no other host', () async {
    final state = container.read(mapStateNotifierProvider);

    expect(state.lightStyleFetched, const AsyncLoading<String>());
    expect(state.darkStyleFetched, const AsyncLoading<String>());

    await pumpEventQueue();
    final settled = container.read(mapStateNotifierProvider);

    expect(settled.lightStyleFetched.hasValue, isFalse);
    expect(settled.darkStyleFetched.hasValue, isFalse);
    expect(settled.lightStyleFetched.hasError, isTrue);
    expect(settled.darkStyleFetched.hasError, isTrue);
  });
}

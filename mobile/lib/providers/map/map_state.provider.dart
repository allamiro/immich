import 'dart:async';

import 'package:flutter/material.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/models/map/map_state.model.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/map/fork_map_style.provider.dart';
import 'package:immich_mobile/providers/server_info.provider.dart';

final mapStateNotifierProvider = NotifierProvider<MapStateNotifier, MapState>(MapStateNotifier.new);

class MapStateNotifier extends Notifier<MapState> {
  @override
  MapState build() {
    final mapConfig = ref.read(appConfigProvider.select((config) => config.map));

    final lightStyleUrl = ref.read(serverInfoProvider).serverConfig.mapLightStyleUrl;
    final darkStyleUrl = ref.read(serverInfoProvider).serverConfig.mapDarkStyleUrl;
    final loadStyle = forkMapStyleLoader(ref, [lightStyleUrl, darkStyleUrl]);

    return MapState(
      themeMode: mapConfig.themeMode,
      showFavoriteOnly: mapConfig.favoritesOnly,
      includeArchived: mapConfig.includeArchived,
      withPartners: mapConfig.withPartners,
      relativeTime: mapConfig.relativeDays,
      lightStyleFetched: loadStyle(lightStyleUrl, (style) => state = state.copyWith(lightStyleFetched: style)),
      darkStyleFetched: loadStyle(darkStyleUrl, (style) => state = state.copyWith(darkStyleFetched: style)),
    );
  }

  void switchTheme(ThemeMode mode) {
    unawaited(ref.read(settingsProvider).write(.mapThemeMode, mode));
    state = state.copyWith(themeMode: mode);
  }
}

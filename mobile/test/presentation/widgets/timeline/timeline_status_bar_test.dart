import 'package:auto_route/auto_route.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/domain/models/timeline.model.dart';
import 'package:immich_mobile/domain/services/timeline.service.dart';
import 'package:immich_mobile/presentation/widgets/timeline/timeline.widget.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/infrastructure/timeline.provider.dart';

import '../../../fixtures/asset.stub.dart';

void main() {
  const photoPageStyle = SystemUiOverlayStyle(
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
    systemNavigationBarIconBrightness: Brightness.light,
  );

  for (final (theme, bar, icons) in [
    (ThemeMode.light, Brightness.light, Brightness.dark),
    (ThemeMode.dark, Brightness.dark, Brightness.light),
  ]) {
    testWidgets('the status bar fits the ${theme.name} timeline again after a photo is closed', (tester) async {
      final assets = List.generate(400, (i) => LocalAssetStub.image1.copyWith(id: 'a$i'));
      final service = TimelineService((
        assetSource: (index, count) async => assets.skip(index).take(count).toList(),
        bucketSource: () => Stream.value([TimeBucket(date: DateTime(2025), assetCount: assets.length)]),
        origin: TimelineOrigin.main,
      ));
      addTearDown(service.dispose);

      final router = RootStackRouter.build(
        routes: [
          AutoRoute(
            initial: true,
            page: PageInfo(
              'Timeline',
              builder: (_) => const Timeline(
                withScrubber: false,
                readOnly: true,
                groupBy: GroupAssetsBy.none,
                appBar: SliverAppBar(),
              ),
            ),
          ),
        ],
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            timelineServiceProvider.overrideWithValue(service),
            appConfigProvider.overrideWithValue(const AppConfig()),
          ],
          child: MaterialApp.router(
            theme: ThemeData.light(),
            darkTheme: ThemeData.dark(),
            themeMode: theme,
            routerConfig: router.config(),
          ),
        ),
      );
      await tester.pump();
      await tester.pump();

      tester
          .state<ScrollableState>(find.descendant(of: find.byType(Timeline), matching: find.byType(Scrollable)).first)
          .position
          .jumpTo(2000);
      await tester.pump(const Duration(milliseconds: 200));

      final navigator = tester.state<NavigatorState>(find.byType(Navigator).first);
      navigator.push(
        MaterialPageRoute<void>(
          builder: (_) => const AnnotatedRegion(value: photoPageStyle, child: SizedBox.expand()),
        ),
      );
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
      expect(SystemChrome.latestStyle?.statusBarBrightness, Brightness.dark);

      navigator.pop();
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }

      expect(SystemChrome.latestStyle?.statusBarBrightness, bar);
      expect(SystemChrome.latestStyle?.statusBarIconBrightness, icons);
      expect(SystemChrome.latestStyle?.systemNavigationBarIconBrightness, icons);
    });
  }
}

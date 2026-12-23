import 'dart:math' as math;

import 'package:auto_route/auto_route.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/domain/models/timeline.model.dart';
import 'package:immich_mobile/domain/services/timeline.service.dart';
import 'package:immich_mobile/presentation/widgets/images/thumbnail_tile.widget.dart';
import 'package:immich_mobile/presentation/widgets/timeline/timeline.widget.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/infrastructure/timeline.provider.dart';

import '../../../fixtures/asset.stub.dart';

void main() {
  const upright = Size(800, 1280);
  const sideways = Size(1280, 800);

  List<int> assetsInTopRow(WidgetTester tester) {
    final tiles = [
      for (final element in find.byType(ThumbnailTile).evaluate())
        (
          index: int.parse((element.widget as ThumbnailTile).asset!.id.substring(1)),
          rect: tester.getRect(find.byWidget(element.widget)),
        ),
    ].where((tile) => tile.rect.bottom > 1);
    final top = tiles.map((tile) => tile.rect.top).reduce(math.min);
    return [
      for (final tile in tiles)
        if ((tile.rect.top - top).abs() < 1) tile.index,
    ];
  }

  for (final (name, from, to) in [('sideways', upright, sideways), ('upright', sideways, upright)]) {
    testWidgets('keeps the photo in view when a tablet is turned $name', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = from;
      addTearDown(tester.view.reset);

      final assets = List<BaseAsset>.generate(2000, (i) => LocalAssetStub.image1.copyWith(id: 'a$i'));
      final service = TimelineService((
        assetSource: (i, n) async => assets.sublist(i, math.min(i + n, assets.length)),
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
                appBar: SliverToBoxAdapter(child: SizedBox.shrink()),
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
          child: MaterialApp.router(routerConfig: router.config()),
        ),
      );
      await tester.pump();
      await tester.pump();

      tester
          .state<ScrollableState>(find.descendant(of: find.byType(Timeline), matching: find.byType(Scrollable)).first)
          .position
          .jumpTo(15000);
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
      tester.takeException();
      final before = assetsInTopRow(tester).reduce(math.min);
      expect(before, greaterThan(100));

      tester.view.physicalSize = to;
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(milliseconds: 200));
      }
      tester.takeException();

      expect(assetsInTopRow(tester), contains(before));
    });
  }
}

import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/album/album.model.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/domain/models/config/album_config.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/domain/services/remote_album.service.dart';
import 'package:immich_mobile/domain/services/timeline.service.dart';
import 'package:immich_mobile/generated/translations.g.dart';
import 'package:immich_mobile/presentation/actions/action.widget.dart';
import 'package:immich_mobile/presentation/actions/move_to_album.action.dart';
import 'package:immich_mobile/presentation/actions/move_to_album_timeline.action.dart';
import 'package:immich_mobile/presentation/widgets/bottom_sheet/archive_bottom_sheet.widget.dart';
import 'package:immich_mobile/presentation/widgets/bottom_sheet/general_bottom_sheet.widget.dart';
import 'package:immich_mobile/presentation/widgets/bottom_sheet/locked_folder_bottom_sheet.widget.dart';
import 'package:immich_mobile/presentation/widgets/bottom_sheet/partner_detail_bottom_sheet.widget.dart';
import 'package:immich_mobile/presentation/widgets/bottom_sheet/remote_album_bottom_sheet.widget.dart';
import 'package:immich_mobile/presentation/widgets/timeline/timeline.state.dart';
import 'package:immich_mobile/providers/album/album_sort_by_options.provider.dart';
import 'package:immich_mobile/providers/infrastructure/album.provider.dart';
import 'package:immich_mobile/providers/infrastructure/remote_album.provider.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/infrastructure/timeline.provider.dart';
import 'package:immich_ui/immich_ui.dart';
import 'package:mocktail/mocktail.dart';

import '../../factories/remote_album_factory.dart';
import '../../factories/remote_asset_factory.dart';
import '../presentation_context.dart';

class _MockTimelineService extends Mock implements TimelineService {}

void main() {
  final translations = StaticTranslations.instance;

  late PresentationContext context;
  late RemoteAlbum album;
  late Set<BaseAsset> selection;

  setUp(() async {
    context = await PresentationContext.create();
    final userId = context.currentUser.id;
    album = RemoteAlbumFactory.create(name: 'Holiday', ownerId: userId);
    selection = {RemoteAssetFactory.create(ownerId: userId), RemoteAssetFactory.create(ownerId: userId)};

    when(() => context.service.asset.service.getRemoteAsset(any())).thenAnswer((_) async => null);
    when(() => context.repository.remoteAlbum.getAll()).thenAnswer((_) async => [album]);
  });

  tearDown(() async {
    context.repository.resetAll();
    await context.dispose();
  });

  Future<void> pumpSheet(WidgetTester tester, Widget sheet, {TimelineOrigin origin = TimelineOrigin.main}) {
    final timeline = _MockTimelineService();
    when(() => timeline.origin).thenReturn(origin);

    return tester.pumpTestWidget(
      context,
      sheet,
      overrides: [
        ...context.selected(selection),
        timelineServiceProvider.overrideWithValue(timeline),
        canEditAlbumProvider(album.id).overrideWith((_) => true),
        remoteAlbumServiceProvider.overrideWithValue(
          RemoteAlbumService(context.repository.remoteAlbum, context.repository.albumApi, context.service.upload),
        ),
        appConfigProvider.overrideWithValue(
          defaultConfig.copyWith(album: const AlbumConfig(sortMode: AlbumSortMode.title, isReverse: false)),
        ),
      ],
    );
  }

  Finder timelineMoveButton() =>
      find.byWidgetPredicate((widget) => widget is ActionColumnButton && widget.action is TimelineMoveToAlbumAction);

  Finder moveToAlbumButton() => find.widgetWithText(ImmichColumnButton, translations.move_to_album);

  void expectMoveToAlbumLeadsTheRow(WidgetTester tester) {
    final buttons = find.byType(ImmichColumnButton);
    final leftEdges = [for (final button in buttons.evaluate()) tester.getTopLeft(find.byWidget(button.widget)).dx];

    expect(leftEdges.length, greaterThan(1));
    expect(tester.getTopLeft(moveToAlbumButton()).dx, leftEdges.reduce(min));
  }

  void useScreen(WidgetTester tester, Size size, {double textScale = 1}) {
    tester.view
      ..devicePixelRatio = 1
      ..physicalSize = size
      ..padding = const FakeViewPadding(bottom: 24)
      ..viewPadding = const FakeViewPadding(bottom: 24);
    tester.platformDispatcher.textScaleFactorTestValue = textScale;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  }

  double lowestLabelEdge(WidgetTester tester) {
    final labels = find.descendant(of: find.byType(ImmichColumnButton), matching: find.byType(Text));
    return [for (final label in labels.evaluate()) tester.getBottomLeft(find.byWidget(label.widget)).dy].reduce(max);
  }

  double sheetHeight(WidgetTester tester) => tester.getSize(find.byType(CustomScrollView)).height;

  group('height of the selection sheets', () {
    const phoneSideways = Size(914, 411);
    const phoneUpright = Size(411, 914);

    for (final textScale in [1.0, 2.0]) {
      testWidgets('shows the whole labels in an album on a phone held sideways at text size $textScale', (
        tester,
      ) async {
        useScreen(tester, phoneSideways, textScale: textScale);
        await pumpSheet(tester, RemoteAlbumBottomSheet(album: album));

        expect(lowestLabelEdge(tester), lessThanOrEqualTo(phoneSideways.height - 24));
      });

      testWidgets('shows the whole labels in Photos on a phone held sideways at text size $textScale', (tester) async {
        useScreen(tester, phoneSideways, textScale: textScale);
        await pumpSheet(tester, const GeneralBottomSheet(minChildSize: 0.23));

        expect(lowestLabelEdge(tester), lessThanOrEqualTo(phoneSideways.height - 24));
      });
    }

    testWidgets('stays clear of the gesture bar when the tabs hide its space from the page', (tester) async {
      useScreen(tester, phoneSideways);
      await pumpSheet(
        tester,
        Builder(
          builder: (context) => MediaQuery.removePadding(
            context: context,
            removeBottom: true,
            child: const GeneralBottomSheet(minChildSize: 0.23),
          ),
        ),
      );

      expect(lowestLabelEdge(tester), lessThanOrEqualTo(phoneSideways.height - 24));
    });

    testWidgets('grows past the largest size of the sheet when the labels need it', (tester) async {
      useScreen(tester, phoneSideways, textScale: 2);
      await pumpSheet(tester, const LockedFolderBottomSheet());

      expect(lowestLabelEdge(tester), lessThanOrEqualTo(phoneSideways.height - 24));
    });

    testWidgets('keeps the height in an album on a phone held upright', (tester) async {
      useScreen(tester, phoneUpright);
      await pumpSheet(tester, RemoteAlbumBottomSheet(album: album));

      expect(sheetHeight(tester), moreOrLessEquals(phoneUpright.height * 0.22, epsilon: 0.5));
    });

    testWidgets('keeps the whole labels while the photos are scrolled on a phone held sideways', (tester) async {
      useScreen(tester, phoneSideways);
      await pumpSheet(tester, const ArchiveBottomSheet());

      ProviderScope.containerOf(
        tester.element(find.byType(ArchiveBottomSheet)),
      ).read(timelineStateProvider.notifier).setScrolling(true);
      await tester.pumpAndSettle();

      expect(lowestLabelEdge(tester), lessThanOrEqualTo(phoneSideways.height - 24));
    });

    testWidgets('fits the labels again after the phone is turned', (tester) async {
      useScreen(tester, phoneUpright);
      await pumpSheet(tester, RemoteAlbumBottomSheet(album: album));

      tester.view.physicalSize = phoneSideways;
      await tester.pumpAndSettle();

      expect(lowestLabelEdge(tester), lessThanOrEqualTo(phoneSideways.height - 24));
    });
  });

  group('TimelineMoveToAlbumAction in the selection sheets', () {
    testWidgets('is shown in the sheet of the main timeline', (tester) async {
      await pumpSheet(tester, const GeneralBottomSheet(minChildSize: 0.23));

      expect(moveToAlbumButton(), findsOneWidget);
      expect(find.descendant(of: timelineMoveButton(), matching: moveToAlbumButton()), findsOneWidget);
    });

    testWidgets('comes first in the sheet of the main timeline', (tester) async {
      await pumpSheet(tester, const GeneralBottomSheet(minChildSize: 0.23));

      expectMoveToAlbumLeadsTheRow(tester);
    });

    testWidgets('leaves the album to album move first in the album sheet', (tester) async {
      await pumpSheet(tester, RemoteAlbumBottomSheet(album: album));

      expectMoveToAlbumLeadsTheRow(tester);
    });

    for (final origin in [
      TimelineOrigin.search,
      TimelineOrigin.map,
      TimelineOrigin.video,
      TimelineOrigin.place,
      TimelineOrigin.person,
      TimelineOrigin.recentlyAdded,
      TimelineOrigin.remoteAssets,
    ]) {
      testWidgets('is not shown when the shared sheet is used by the ${origin.name} timeline', (tester) async {
        await pumpSheet(tester, const GeneralBottomSheet(minChildSize: 0.23), origin: origin);

        expect(moveToAlbumButton(), findsNothing);
      });
    }

    testWidgets('is not part of the archive sheet', (tester) async {
      await pumpSheet(tester, const ArchiveBottomSheet());

      expect(timelineMoveButton(), findsNothing);
      expect(moveToAlbumButton(), findsNothing);
    });

    testWidgets('is not part of the locked folder sheet', (tester) async {
      await pumpSheet(tester, const LockedFolderBottomSheet());

      expect(timelineMoveButton(), findsNothing);
      expect(moveToAlbumButton(), findsNothing);
    });

    testWidgets('is not part of the partner sheet', (tester) async {
      await pumpSheet(tester, const PartnerDetailBottomSheet());

      expect(timelineMoveButton(), findsNothing);
      expect(moveToAlbumButton(), findsNothing);
    });

    testWidgets('leaves the album sheet with only the album to album move', (tester) async {
      await pumpSheet(tester, RemoteAlbumBottomSheet(album: album));

      expect(timelineMoveButton(), findsNothing);
      expect(
        find.byWidgetPredicate((widget) => widget is ActionColumnButton && widget.action is MoveToAlbumAction),
        findsOneWidget,
      );
      expect(moveToAlbumButton(), findsOneWidget);
    });
  });
}

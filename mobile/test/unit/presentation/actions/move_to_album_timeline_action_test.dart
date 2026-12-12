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
import 'package:immich_mobile/presentation/actions/move_to_album_timeline.action.dart';
import 'package:immich_mobile/presentation/widgets/album/album_tile.dart';
import 'package:immich_mobile/presentation/widgets/album/move_duplicates_dialog.widget.dart';
import 'package:immich_mobile/providers/album/album_sort_by_options.provider.dart';
import 'package:immich_mobile/providers/infrastructure/album.provider.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
import 'package:immich_mobile/providers/infrastructure/timeline.provider.dart';
import 'package:immich_mobile/providers/infrastructure/toast.provider.dart';
import 'package:immich_mobile/providers/timeline/multiselect.provider.dart';
import 'package:immich_ui/immich_ui.dart';
import 'package:mocktail/mocktail.dart';
import 'package:openapi/api.dart' show ApiException;

import '../../../infrastructure/repository.mock.dart';
import '../../factories/local_asset_factory.dart';
import '../../factories/remote_album_factory.dart';
import '../../factories/remote_asset_factory.dart';
import '../presentation_context.dart';

class _MockTimelineService extends Mock implements TimelineService {}

void main() {
  final translations = StaticTranslations.instance;

  late PresentationContext context;
  late MockRemoteAlbumRepository remoteAlbumRepository;
  late MockAlbumApiRepository albumApiRepository;

  late RemoteAlbum otherAlbum;
  late RemoteAlbum targetAlbum;
  late List<RemoteAsset> selectedAssets;
  late List<String> selectedIds;

  setUpAll(() {
    registerFallbackValue(RemoteAlbumFactory.create());
  });

  setUp(() async {
    context = await PresentationContext.create();
    remoteAlbumRepository = context.repository.remoteAlbum;
    albumApiRepository = context.repository.albumApi;

    final userId = context.currentUser.id;
    otherAlbum = RemoteAlbumFactory.create(name: 'Weekend', ownerId: userId);
    targetAlbum = RemoteAlbumFactory.create(name: 'Target album', ownerId: userId);
    selectedAssets = [RemoteAssetFactory.create(ownerId: userId), RemoteAssetFactory.create(ownerId: userId)];
    selectedIds = selectedAssets.map((asset) => asset.id).toList();

    when(() => context.service.asset.service.getRemoteAsset(any())).thenAnswer((_) async => null);
    when(() => remoteAlbumRepository.getAll()).thenAnswer((_) async => [otherAlbum, targetAlbum]);
    when(() => remoteAlbumRepository.get(any())).thenAnswer((_) async => null);
    when(() => remoteAlbumRepository.moveTimelineAssets(any(), any())).thenAnswer((_) async {});
    when(() => remoteAlbumRepository.create(any(), any())).thenAnswer((_) async {});
  });

  tearDown(() async {
    context.repository.resetAll();
    await context.dispose();
  });

  TimelineService timelineOf(TimelineOrigin origin) {
    final timeline = _MockTimelineService();
    when(() => timeline.origin).thenReturn(origin);
    return timeline;
  }

  Future<void> pumpAction(
    WidgetTester tester, {
    Set<BaseAsset>? selection,
    TimelineOrigin origin = TimelineOrigin.main,
  }) {
    return tester.pumpTestWidget(
      context,
      const Center(
        child: ActionColumnButton(action: TimelineMoveToAlbumAction(source: .timeline)),
      ),
      overrides: [
        ...context.selected(selection ?? selectedAssets.toSet()),
        timelineServiceProvider.overrideWithValue(timelineOf(origin)),
        remoteAlbumServiceProvider.overrideWithValue(
          RemoteAlbumService(remoteAlbumRepository, albumApiRepository, context.service.upload),
        ),
        toastServiceProvider.overrideWithValue(context.service.toast),
        appConfigProvider.overrideWithValue(
          defaultConfig.copyWith(album: const AlbumConfig(sortMode: AlbumSortMode.title, isReverse: false)),
        ),
      ],
    );
  }

  Set<BaseAsset> selectionOf(WidgetTester tester) {
    final container = ProviderScope.containerOf(tester.element(find.byType(ActionColumnButton)));
    return container.read(multiSelectProvider).selectedAssets;
  }

  Future<void> pumpWhilePicking(WidgetTester tester) async {
    for (var frame = 0; frame < 5; frame++) {
      await tester.pump(const Duration(milliseconds: 200));
    }
  }

  Future<void> openPicker(WidgetTester tester) async {
    await tester.tap(find.byType(ImmichColumnButton));
    await pumpWhilePicking(tester);
  }

  Future<void> pickTargetAlbum(WidgetTester tester) async {
    await tester.tap(find.widgetWithText(AlbumTile, targetAlbum.name));
    await tester.pumpAndSettle();
  }

  void stubMove({required List<String> moved, required List<String> failed, List<String>? requested}) {
    when(
      () => albumApiRepository.moveTimelineAssets(targetAlbum.id, requested ?? selectedIds),
    ).thenAnswer((_) async => (moved: moved, failed: failed));
  }

  String successToast() => verify(() => context.service.toast.success(captureAny())).captured.single as String;

  String errorToast() => verify(() => context.service.toast.error(captureAny())).captured.single as String;

  group('TimelineMoveToAlbumAction', () {
    testWidgets('is labelled move to album with the album move icon', (tester) async {
      await pumpAction(tester);

      expect(find.text(translations.move_to_album), findsOneWidget);
      expect(find.byIcon(Icons.drive_file_move_outline), findsOneWidget);
    });

    for (final origin in TimelineOrigin.values.where((origin) => origin != TimelineOrigin.main)) {
      testWidgets('is hidden in the ${origin.name} timeline', (tester) async {
        await pumpAction(tester, origin: origin);

        expect(find.byType(ImmichColumnButton), findsNothing);
      });
    }

    testWidgets('is hidden when no selected asset belongs to the user', (tester) async {
      await pumpAction(tester, selection: {RemoteAssetFactory.create()});

      expect(find.byType(ImmichColumnButton), findsNothing);
    });

    testWidgets('is hidden for a local-only asset', (tester) async {
      await pumpAction(tester, selection: {LocalAssetFactory.create()});

      expect(find.byType(ImmichColumnButton), findsNothing);
    });

    testWidgets('opens the album picker with every album and a new album option', (tester) async {
      await pumpAction(tester);

      await openPicker(tester);

      expect(find.text(translations.move_to_album), findsNWidgets(2));
      expect(find.text(translations.common_create_new_album), findsOneWidget);
      expect(find.widgetWithText(AlbumTile, targetAlbum.name), findsOneWidget);
      expect(find.widgetWithText(AlbumTile, otherAlbum.name), findsOneWidget);
    });

    testWidgets('moves nothing when the picker is dismissed', (tester) async {
      await pumpAction(tester);
      await openPicker(tester);

      Navigator.of(tester.element(find.byType(AlbumTile).first)).pop();
      await tester.pumpAndSettle();

      verifyNever(() => albumApiRepository.moveTimelineAssets(any(), any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('moves the selected assets with one request, archives them locally and clears the selection', (
      tester,
    ) async {
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verify(() => albumApiRepository.moveTimelineAssets(targetAlbum.id, selectedIds)).called(1);
      verify(() => remoteAlbumRepository.moveTimelineAssets(targetAlbum.id, selectedIds)).called(1);
      expect(find.byType(AlbumTile), findsNothing);
      expect(successToast(), translations.assets_moved_to_album_archived_count(count: 2, album: targetAlbum.name));
      verifyNever(() => context.service.toast.error(any()));
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('does not ask about assets that are already in the album', (tester) async {
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verifyNever(() => remoteAlbumRepository.getAssetIdsInAlbum(any(), any()));
      expect(find.byType(MoveDuplicatesDialog), findsNothing);
    });

    testWidgets('sends only the assets of the user and counts the others as not moved', (tester) async {
      final partnerAsset = RemoteAssetFactory.create();
      final localAsset = LocalAssetFactory.create();
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester, selection: {...selectedAssets, partnerAsset, localAsset});
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verify(() => albumApiRepository.moveTimelineAssets(targetAlbum.id, selectedIds)).called(1);
      expect(
        successToast(),
        '${translations.assets_moved_to_album_archived_count(count: 2, album: targetAlbum.name)}\n'
        '${translations.assets_cannot_be_moved_to_album_count(count: 2)}',
      );
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('changes only the assets the server moved and reports the others', (tester) async {
      stubMove(moved: [selectedIds.first], failed: [selectedIds.last]);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verify(() => remoteAlbumRepository.moveTimelineAssets(targetAlbum.id, [selectedIds.first])).called(1);
      expect(
        successToast(),
        '${translations.assets_moved_to_album_archived_count(count: 1, album: targetAlbum.name)}\n'
        '${translations.assets_cannot_be_moved_to_album_count(count: 1)}',
      );
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('says in plain English that the moved asset is archived and names the album', (tester) async {
      stubMove(moved: [selectedIds.first], failed: [selectedIds.last]);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      expect(
        successToast(),
        "Moved 1 asset to Target album. It's archived, so Photos no longer shows it.\n"
        'Could not move 1 asset to the album',
      );
    });

    testWidgets('names an album without a name as an unnamed album', (tester) async {
      targetAlbum = RemoteAlbumFactory.create(name: '', ownerId: context.currentUser.id);
      when(() => remoteAlbumRepository.getAll()).thenAnswer((_) async => [otherAlbum, targetAlbum]);
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);

      await tester.tap(find.byType(AlbumTile).first);
      await tester.pumpAndSettle();

      expect(
        successToast(),
        translations.assets_moved_to_album_archived_count(count: 2, album: translations.unnamed_album),
      );
    });

    testWidgets('keeps the selection and changes nothing when no asset could be moved', (tester) async {
      stubMove(moved: [], failed: selectedIds);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verifyNever(() => remoteAlbumRepository.moveTimelineAssets(any(), any()));
      expect(errorToast(), translations.assets_cannot_be_moved_to_album_count(count: 2));
      verifyNever(() => context.service.toast.success(any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('keeps the selection, changes nothing and shows one error when the request fails', (tester) async {
      when(
        () => albumApiRepository.moveTimelineAssets(targetAlbum.id, selectedIds),
      ).thenThrow(ApiException(400, 'Bad Request'));
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verifyNever(() => remoteAlbumRepository.moveTimelineAssets(any(), any()));
      expect(errorToast(), translations.errors.error_moving_assets_to_album);
      verifyNever(() => context.service.toast.success(any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('moves the selected assets to an album created from the picker', (tester) async {
      final newAlbum = RemoteAlbumFactory.create(name: 'New album', ownerId: context.currentUser.id);
      when(
        () => albumApiRepository.createDriftAlbum('New album', context.currentUser, assetIds: <String>[]),
      ).thenAnswer((_) async => newAlbum);
      when(
        () => albumApiRepository.moveTimelineAssets(newAlbum.id, selectedIds),
      ).thenAnswer((_) async => (moved: selectedIds, failed: <String>[]));
      await pumpAction(tester);
      await openPicker(tester);

      await tester.tap(find.text(translations.common_create_new_album));
      await pumpWhilePicking(tester);
      await tester.enterText(find.byType(TextFormField), 'New album');
      await tester.tap(find.text(translations.create_album));
      await tester.pumpAndSettle();

      verify(() => albumApiRepository.moveTimelineAssets(newAlbum.id, selectedIds)).called(1);
      expect(successToast(), translations.assets_moved_to_album_archived_count(count: 2, album: 'New album'));
      expect(selectionOf(tester), isEmpty);
    });
  });
}

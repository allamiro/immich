import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/models/album/album.model.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/domain/models/config/album_config.dart';
import 'package:immich_mobile/domain/models/config/app_config.dart';
import 'package:immich_mobile/domain/services/remote_album.service.dart';
import 'package:immich_mobile/generated/translations.g.dart';
import 'package:immich_mobile/presentation/actions/action.widget.dart';
import 'package:immich_mobile/presentation/actions/move_to_album.action.dart';
import 'package:immich_mobile/presentation/widgets/album/album_tile.dart';
import 'package:immich_mobile/presentation/widgets/album/move_duplicates_dialog.widget.dart';
import 'package:immich_mobile/providers/album/album_sort_by_options.provider.dart';
import 'package:immich_mobile/providers/infrastructure/album.provider.dart';
import 'package:immich_mobile/providers/infrastructure/settings.provider.dart';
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

void main() {
  final translations = StaticTranslations.instance;

  late PresentationContext context;
  late MockRemoteAlbumRepository remoteAlbumRepository;
  late MockAlbumApiRepository albumApiRepository;

  late RemoteAlbum sourceAlbum;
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
    sourceAlbum = RemoteAlbumFactory.create(name: 'Source album', ownerId: userId);
    targetAlbum = RemoteAlbumFactory.create(name: 'Target album', ownerId: userId);
    selectedAssets = [RemoteAssetFactory.create(ownerId: userId), RemoteAssetFactory.create(ownerId: userId)];
    selectedIds = selectedAssets.map((asset) => asset.id).toList();

    when(() => context.service.asset.service.getRemoteAsset(any())).thenAnswer((_) async => null);
    when(() => remoteAlbumRepository.getAll()).thenAnswer((_) async => [sourceAlbum, targetAlbum]);
    when(() => remoteAlbumRepository.get(any())).thenAnswer((_) async => null);
    when(() => remoteAlbumRepository.moveAssets(any(), any(), any())).thenAnswer((_) async {});
    when(() => remoteAlbumRepository.create(any(), any())).thenAnswer((_) async {});
    when(() => remoteAlbumRepository.getAssetIdsInAlbum(any(), any())).thenAnswer((_) async => <String>{});
  });

  tearDown(() async {
    context.repository.resetAll();
    await context.dispose();
  });

  Future<void> pumpAction(
    WidgetTester tester, {
    Set<BaseAsset>? selection,
    bool ownsAlbum = true,
    bool showAction = true,
  }) {
    return tester.pumpTestWidget(
      context,
      Center(
        child: showAction
            ? ActionColumnButton(
                action: MoveToAlbumAction(source: .timeline, albumId: sourceAlbum.id, ownsAlbum: ownsAlbum),
              )
            : const SizedBox.shrink(),
      ),
      expectSettle: showAction,
      overrides: [
        ...context.selected(selection ?? selectedAssets.toSet()),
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
      () => albumApiRepository.moveAssets(sourceAlbum.id, targetAlbum.id, requested ?? selectedIds),
    ).thenAnswer((_) async => (moved: moved, failed: failed));
  }

  void stubAlreadyInTarget(Set<String> assetIds) {
    when(() => remoteAlbumRepository.getAssetIdsInAlbum(targetAlbum.id, selectedIds)).thenAnswer((_) async => assetIds);
  }

  Future<void> pickTargetAlbumWithDuplicates(WidgetTester tester) async {
    await tester.tap(find.widgetWithText(AlbumTile, targetAlbum.name));
    await pumpWhilePicking(tester);
  }

  Future<void> choose(WidgetTester tester, String label) async {
    await tester.tap(find.widgetWithText(TextButton, label));
    await tester.pumpAndSettle();
  }

  String successToast() => verify(() => context.service.toast.success(captureAny())).captured.single as String;

  String errorToast() => verify(() => context.service.toast.error(captureAny())).captured.single as String;

  group('MoveToAlbumAction', () {
    testWidgets('is labelled move to album', (tester) async {
      await pumpAction(tester);

      expect(find.text(translations.move_to_album), findsOneWidget);
      expect(find.byIcon(Icons.drive_file_move_outline), findsOneWidget);
    });

    testWidgets('is shown for owned assets in an album of another user', (tester) async {
      await pumpAction(tester, ownsAlbum: false);

      expect(find.byType(ImmichColumnButton), findsOneWidget);
    });

    testWidgets('is hidden when the user owns neither the album nor every selected asset', (tester) async {
      await pumpAction(tester, selection: {selectedAssets.first, RemoteAssetFactory.create()}, ownsAlbum: false);

      expect(find.byType(ImmichColumnButton), findsNothing);
    });

    testWidgets('is hidden for a local-only asset', (tester) async {
      await pumpAction(tester, selection: {LocalAssetFactory.create()});

      expect(find.byType(ImmichColumnButton), findsNothing);
    });

    testWidgets('opens the album picker without the source album', (tester) async {
      await pumpAction(tester);

      await openPicker(tester);

      expect(find.text(translations.move_to_album), findsNWidgets(2));
      expect(find.text(translations.common_create_new_album), findsOneWidget);
      expect(find.widgetWithText(AlbumTile, targetAlbum.name), findsOneWidget);
      expect(find.widgetWithText(AlbumTile, sourceAlbum.name), findsNothing);
    });

    testWidgets('moves nothing when the picker is dismissed', (tester) async {
      await pumpAction(tester);
      await openPicker(tester);

      Navigator.of(tester.element(find.byType(AlbumTile))).pop();
      await tester.pumpAndSettle();

      verifyNever(() => albumApiRepository.moveAssets(any(), any(), any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('moves the selected assets with one request and clears the selection', (tester) async {
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verify(() => albumApiRepository.moveAssets(sourceAlbum.id, targetAlbum.id, selectedIds)).called(1);
      verify(() => remoteAlbumRepository.moveAssets(sourceAlbum.id, targetAlbum.id, selectedIds)).called(1);
      expect(find.byType(AlbumTile), findsNothing);
      expect(successToast(), translations.assets_moved_to_album_count(count: 2));
      verifyNever(() => context.service.toast.error(any()));
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('reports the moved count and the assets that could not be moved', (tester) async {
      stubMove(moved: [selectedIds.first], failed: [selectedIds.last]);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verify(() => remoteAlbumRepository.moveAssets(sourceAlbum.id, targetAlbum.id, [selectedIds.first])).called(1);
      expect(
        successToast(),
        '${translations.assets_moved_to_album_count(count: 1)}\n'
        '${translations.assets_cannot_be_moved_to_album_count(count: 1)}',
      );
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('keeps the selection when no asset could be moved', (tester) async {
      stubMove(moved: [], failed: selectedIds);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verifyNever(() => remoteAlbumRepository.moveAssets(any(), any(), any()));
      expect(errorToast(), translations.assets_cannot_be_moved_to_album_count(count: 2));
      verifyNever(() => context.service.toast.success(any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('keeps the selection and shows one error when the request fails', (tester) async {
      when(
        () => albumApiRepository.moveAssets(sourceAlbum.id, targetAlbum.id, selectedIds),
      ).thenThrow(ApiException(400, 'Bad Request'));
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verifyNever(() => remoteAlbumRepository.moveAssets(any(), any(), any()));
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
        () => albumApiRepository.moveAssets(sourceAlbum.id, newAlbum.id, selectedIds),
      ).thenAnswer((_) async => (moved: selectedIds, failed: <String>[]));
      await pumpAction(tester);
      await openPicker(tester);

      await tester.tap(find.text(translations.common_create_new_album));
      await pumpWhilePicking(tester);
      await tester.enterText(find.byType(TextFormField), 'New album');
      await tester.tap(find.text(translations.create_album));
      await tester.pumpAndSettle();

      verify(
        () => albumApiRepository.createDriftAlbum('New album', context.currentUser, assetIds: <String>[]),
      ).called(1);
      verify(() => albumApiRepository.moveAssets(sourceAlbum.id, newAlbum.id, selectedIds)).called(1);
      expect(successToast(), translations.assets_moved_to_album_count(count: 2));
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('looks for duplicates only in the target album', (tester) async {
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verify(() => remoteAlbumRepository.getAssetIdsInAlbum(targetAlbum.id, selectedIds)).called(1);
      expect(find.byType(MoveDuplicatesDialog), findsNothing);
    });

    testWidgets('asks once when some assets are already in the target and moves all of them', (tester) async {
      stubAlreadyInTarget({selectedIds.first});
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbumWithDuplicates(tester);

      expect(
        find.text(translations.move_to_album_duplicates_some_title(count: 1, album: targetAlbum.name)),
        findsOneWidget,
      );
      expect(find.text(translations.move_to_album_duplicates_some_description(count: 1)), findsOneWidget);
      expect(find.widgetWithText(TextButton, translations.cancel), findsOneWidget);
      expect(find.widgetWithText(TextButton, translations.move_to_album_duplicates_skip(count: 1)), findsOneWidget);
      verifyNever(() => albumApiRepository.moveAssets(any(), any(), any()));

      await choose(tester, translations.move_to_album_duplicates_move_all);

      verify(() => albumApiRepository.moveAssets(sourceAlbum.id, targetAlbum.id, selectedIds)).called(1);
      expect(
        successToast(),
        '${translations.assets_moved_to_album_count(count: 1)}\n'
        '${translations.assets_removed_already_in_album_count(count: 1, album: targetAlbum.name)}',
      );
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('moves nothing when the action is gone before the question is answered', (tester) async {
      stubAlreadyInTarget({selectedIds.first});
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      await pumpAction(tester, showAction: false);
      expect(find.byType(ActionColumnButton), findsNothing);
      expect(find.byType(MoveDuplicatesDialog), findsOneWidget);

      await choose(tester, translations.move_to_album_duplicates_move_all);

      verifyNever(() => albumApiRepository.moveAssets(any(), any(), any()));
      verifyNever(() => context.service.toast.success(any()));
      verifyNever(() => context.service.toast.error(any()));
    });

    testWidgets('moves only the other assets when the duplicates are skipped', (tester) async {
      stubAlreadyInTarget({selectedIds.first});
      stubMove(moved: [selectedIds.last], failed: [], requested: [selectedIds.last]);
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      await choose(tester, translations.move_to_album_duplicates_skip(count: 1));

      verify(() => albumApiRepository.moveAssets(sourceAlbum.id, targetAlbum.id, [selectedIds.last])).called(1);
      verify(() => remoteAlbumRepository.moveAssets(sourceAlbum.id, targetAlbum.id, [selectedIds.last])).called(1);
      expect(successToast(), translations.assets_moved_to_album_skipped_count(moved: 1, skipped: 1));
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('names the skipped assets when the others could not be moved', (tester) async {
      stubAlreadyInTarget({selectedIds.first});
      stubMove(moved: [], failed: [selectedIds.last], requested: [selectedIds.last]);
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      await choose(tester, translations.move_to_album_duplicates_skip(count: 1));

      verifyNever(() => remoteAlbumRepository.moveAssets(any(), any(), any()));
      expect(
        errorToast(),
        '${translations.assets_cannot_be_moved_to_album_count(count: 1)}\n'
        '${translations.assets_skipped_already_in_album_count(count: 1)}',
      );
      verifyNever(() => context.service.toast.success(any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('moves nothing and keeps the selection when the question is cancelled', (tester) async {
      stubAlreadyInTarget({selectedIds.first});
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      await choose(tester, translations.cancel);

      expect(find.byType(MoveDuplicatesDialog), findsNothing);
      verifyNever(() => albumApiRepository.moveAssets(any(), any(), any()));
      verifyNever(() => context.service.toast.success(any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('removes the assets from this album when all are already in the target', (tester) async {
      stubAlreadyInTarget(selectedIds.toSet());
      stubMove(moved: selectedIds, failed: []);
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      expect(
        find.text(translations.move_to_album_duplicates_all_title(count: 2, album: targetAlbum.name)),
        findsOneWidget,
      );
      expect(find.text(translations.move_to_album_duplicates_all_description(count: 2)), findsOneWidget);
      expect(find.widgetWithText(TextButton, translations.move_to_album_duplicates_move_all), findsNothing);

      await choose(tester, translations.move_to_album_duplicates_remove);

      verify(() => albumApiRepository.moveAssets(sourceAlbum.id, targetAlbum.id, selectedIds)).called(1);
      expect(successToast(), translations.assets_removed_already_in_album_count(count: 2, album: targetAlbum.name));
      expect(selectionOf(tester), isEmpty);
    });

    testWidgets('reports the removed count and the assets that could not be moved', (tester) async {
      stubAlreadyInTarget(selectedIds.toSet());
      stubMove(moved: [selectedIds.first], failed: [selectedIds.last]);
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      await choose(tester, translations.move_to_album_duplicates_remove);

      expect(
        successToast(),
        '${translations.assets_removed_already_in_album_count(count: 1, album: targetAlbum.name)}\n'
        '${translations.assets_cannot_be_moved_to_album_count(count: 1)}',
      );
    });

    testWidgets('keeps the assets in both albums when the person chooses so', (tester) async {
      stubAlreadyInTarget(selectedIds.toSet());
      await pumpAction(tester);
      await openPicker(tester);
      await pickTargetAlbumWithDuplicates(tester);

      await choose(tester, translations.move_to_album_duplicates_keep_both);

      verifyNever(() => albumApiRepository.moveAssets(any(), any(), any()));
      verifyNever(() => context.service.toast.success(any()));
      verifyNever(() => context.service.toast.error(any()));
      expect(selectionOf(tester), selectedAssets.toSet());
    });

    testWidgets('moves nothing and shows the move error when the check fails', (tester) async {
      when(
        () => remoteAlbumRepository.getAssetIdsInAlbum(targetAlbum.id, selectedIds),
      ).thenThrow(StateError('database closed'));
      await pumpAction(tester);
      await openPicker(tester);

      await pickTargetAlbum(tester);

      verifyNever(() => albumApiRepository.moveAssets(any(), any(), any()));
      expect(errorToast(), translations.errors.error_moving_assets_to_album);
      expect(selectionOf(tester), selectedAssets.toSet());
    });
  });
}

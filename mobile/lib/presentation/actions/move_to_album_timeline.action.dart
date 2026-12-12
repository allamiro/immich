import 'package:flutter/material.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/constants/enums.dart';
import 'package:immich_mobile/domain/models/album/album.model.dart';
import 'package:immich_mobile/domain/services/timeline.service.dart';
import 'package:immich_mobile/extensions/build_context_extensions.dart';
import 'package:immich_mobile/generated/translations.g.dart';
import 'package:immich_mobile/presentation/actions/action.dart';
import 'package:immich_mobile/presentation/widgets/album/album_selector.widget.dart';
import 'package:immich_mobile/presentation/widgets/bottom_sheet/base_bottom_sheet.widget.dart';
import 'package:immich_mobile/providers/infrastructure/album.provider.dart';
import 'package:immich_mobile/providers/infrastructure/timeline.provider.dart';
import 'package:immich_mobile/providers/infrastructure/toast.provider.dart';

typedef _State = ({List<String> assetIds, int selectedCount});

final _stateProvider = Provider.family.autoDispose<_State?, ActionSource>((ref, source) {
  final origin = ref.watch(timelineServiceProvider.select((timeline) => timeline.origin));
  if (origin != TimelineOrigin.main) {
    return null;
  }

  final assetIds = ref
      .watch(ownedAssetsActionProvider(source))
      .visibility(.timeline)
      .map((asset) => asset.id)
      .toList(growable: false);
  if (assetIds.isEmpty) {
    return null;
  }

  return (assetIds: assetIds, selectedCount: ref.watch(assetsActionProvider(source)).length);
}, dependencies: [timelineServiceProvider, assetsActionProvider, ownedAssetsActionProvider]);

class TimelineMoveToAlbumAction extends AssetActionBuilder {
  const TimelineMoveToAlbumAction({required super.source});

  @override
  ActionItem? create(BuildContext context, WidgetRef ref) {
    final state = ref.watch(_stateProvider(source));
    if (state == null) {
      return null;
    }

    return .new(
      icon: Icons.drive_file_move_outline,
      label: context.t.move_to_album,
      onAction: () => _move(context, ref, state),
    );
  }

  Future<RemoteAlbum?> _pickAlbum(BuildContext context) {
    return showModalBottomSheet<RemoteAlbum>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheetContext) {
        void onAlbumSelected(RemoteAlbum album) => Navigator.of(sheetContext).pop(album);

        return BaseBottomSheet(
          actions: const [],
          slivers: [
            MoveToAlbumHeader(onAlbumCreated: onAlbumSelected),
            AlbumSelector(onAlbumSelected: onAlbumSelected),
          ],
          initialChildSize: 0.6,
          minChildSize: 0.3,
          maxChildSize: 0.95,
          expand: false,
          backgroundColor: context.isDarkTheme ? Colors.black : Colors.white,
        );
      },
    );
  }

  Future<void> _move(BuildContext context, WidgetRef ref, _State state) async {
    final album = await _pickAlbum(context);
    if (album == null || !context.mounted) {
      return;
    }

    final translations = context.t;
    final albumNotifier = ref.read(remoteAlbumProvider.notifier);
    final toastService = ref.read(toastServiceProvider);
    final clearSelection = ref.read(clearSelectionProvider(source));

    final List<String> movedIds;
    try {
      movedIds = await albumNotifier.moveTimelineAssets(albumId: album.id, assetIds: state.assetIds);
    } catch (_) {
      toastService.error(translations.errors.error_moving_assets_to_album);
      return;
    }

    final notMovedCount = state.selectedCount - movedIds.length;
    final notMovedMessage = translations.assets_cannot_be_moved_to_album_count(count: notMovedCount);
    if (movedIds.isEmpty) {
      toastService.error(notMovedMessage);
      return;
    }

    final albumName = album.name.isEmpty ? translations.unnamed_album : album.name;
    final movedMessage = translations.assets_moved_to_album_archived_count(count: movedIds.length, album: albumName);
    clearSelection();
    toastService.success(notMovedCount > 0 ? '$movedMessage\n$notMovedMessage' : movedMessage);
  }
}

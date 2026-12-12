import 'package:flutter/material.dart';
import 'package:immich_mobile/extensions/build_context_extensions.dart';
import 'package:immich_mobile/generated/translations.g.dart';

enum MoveDuplicatesChoice { all, skip }

Future<MoveDuplicatesChoice?> showMoveDuplicatesDialog(
  BuildContext context, {
  required String albumName,
  required int duplicateCount,
  required int totalCount,
}) {
  return showDialog<MoveDuplicatesChoice>(
    context: context,
    builder: (_) => MoveDuplicatesDialog(albumName: albumName, duplicateCount: duplicateCount, totalCount: totalCount),
  );
}

class MoveDuplicatesDialog extends StatelessWidget {
  final String albumName;
  final int duplicateCount;
  final int totalCount;

  const MoveDuplicatesDialog({
    super.key,
    required this.albumName,
    required this.duplicateCount,
    required this.totalCount,
  });

  @override
  Widget build(BuildContext context) {
    final translations = context.t;
    final allDuplicates = duplicateCount == totalCount;
    final primaryStyle = TextStyle(color: context.primaryColor, fontWeight: FontWeight.bold);

    void close([MoveDuplicatesChoice? choice]) => Navigator.of(context).pop(choice);

    return AlertDialog(
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(10))),
      title: Text(
        allDuplicates
            ? translations.move_to_album_duplicates_all_title(count: duplicateCount, album: albumName)
            : translations.move_to_album_duplicates_some_title(count: duplicateCount, album: albumName),
      ),
      content: Text(
        allDuplicates
            ? translations.move_to_album_duplicates_all_description(count: duplicateCount)
            : translations.move_to_album_duplicates_some_description(count: duplicateCount),
      ),
      actions: allDuplicates
          ? [
              TextButton(onPressed: close, child: Text(translations.move_to_album_duplicates_keep_both)),
              TextButton(
                onPressed: () => close(MoveDuplicatesChoice.all),
                child: Text(translations.move_to_album_duplicates_remove, style: primaryStyle),
              ),
            ]
          : [
              TextButton(onPressed: close, child: Text(translations.cancel)),
              TextButton(
                onPressed: () => close(MoveDuplicatesChoice.skip),
                child: Text(translations.move_to_album_duplicates_skip(count: duplicateCount)),
              ),
              TextButton(
                onPressed: () => close(MoveDuplicatesChoice.all),
                child: Text(translations.move_to_album_duplicates_move_all, style: primaryStyle),
              ),
            ],
    );
  }
}

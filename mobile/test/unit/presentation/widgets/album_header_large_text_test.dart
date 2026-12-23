import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/presentation/widgets/album/album_selector.widget.dart';

import '../presentation_context.dart';

void main() {
  late PresentationContext context;

  setUp(() async => context = await PresentationContext.create());

  tearDown(() async {
    context.repository.resetAll();
    await context.dispose();
  });

  for (final (name, header) in [
    ('add to album', const AddToAlbumHeader()),
    ('move to album', MoveToAlbumHeader(onAlbumCreated: (_) {})),
  ]) {
    testWidgets('the $name header fits a phone with double text size', (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);

      await tester.pumpTestWidget(context, CustomScrollView(slivers: [header]));

      expect(tester.takeException(), isNull);
      expect(tester.getRect(find.byType(TextButton)).right, lessThanOrEqualTo(360));
    });
  }
}

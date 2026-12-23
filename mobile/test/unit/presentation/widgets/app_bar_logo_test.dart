import 'package:flutter/material.dart';
import 'package:flutter_svg/svg.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/presentation/widgets/sliver_app_bar/app_bar_logo.widget.dart';

void main() {
  const horizontalMargin = 16.0;

  Future<Rect> pumpLogo(WidgetTester tester, Size window, {double actionsWidth = 0}) async {
    tester.view.physicalSize = window;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          appBar: AppBar(
            centerTitle: false,
            title: const AppBarLogo(),
            actions: [SizedBox(width: actionsWidth)],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    return tester.getRect(find.byType(SvgPicture));
  }

  testWidgets('is 24dp high on a phone', (tester) async {
    final logo = await pumpLogo(tester, const Size(411, 914));

    expect(logo.height, 24);
    expect(logo.left, horizontalMargin);
  });

  testWidgets('is 32dp high from a 600dp wide window', (tester) async {
    final portraitTablet = await pumpLogo(tester, const Size(600, 960));
    expect(portraitTablet.height, 32);

    final landscapeTablet = await pumpLogo(tester, const Size(1280, 800));
    expect(landscapeTablet.height, 32);
    expect(landscapeTablet.left, horizontalMargin);
  });

  testWidgets('keeps its size next to the sync, backup and profile icons on a 360dp phone', (tester) async {
    final alone = await pumpLogo(tester, const Size(360, 800));
    final besideIcons = await pumpLogo(tester, const Size(360, 800), actionsWidth: 148);

    expect(besideIcons, alone);
  });

  testWidgets('tells screen readers the app name', (tester) async {
    await pumpLogo(tester, const Size(411, 914));

    expect(find.bySemanticsLabel('Allamiro Photos'), findsOneWidget);
  });
}

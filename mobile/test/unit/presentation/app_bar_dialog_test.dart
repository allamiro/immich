import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/providers/auth.provider.dart';
import 'package:immich_mobile/providers/infrastructure/readonly_mode.provider.dart';
import 'package:immich_mobile/providers/locale_provider.dart';
import 'package:immich_mobile/widgets/common/app_bar_dialog/app_bar_dialog.dart';
import 'package:mocktail/mocktail.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../../service.mocks.dart';
import 'presentation_context.dart';

class TestAuthNotifier extends AuthNotifier {
  TestAuthNotifier(Ref ref)
    : super(
        MockAuthService(),
        MockApiService(),
        MockUserService(),
        MockSecureStorageService(),
        MockWidgetService(),
        ref,
      );
}

class TestReadOnlyModeNotifier extends ReadOnlyModeNotifier {
  @override
  bool build() => false;
}

const urlLauncherChannel = MethodChannel('plugins.flutter.io/url_launcher');

void main() {
  late PresentationContext context;
  late List<String> launchedUrls;

  setUp(() async {
    context = await PresentationContext.create();
    launchedUrls = [];
    PackageInfo.setMockInitialValues(
      appName: 'Immich',
      packageName: 'app.alextran.immich',
      version: '1.0.0',
      buildNumber: '1',
      buildSignature: '',
    );
    when(() => context.service.serverInfo.getDiskInfo()).thenAnswer((_) async => null);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(urlLauncherChannel, (
      call,
    ) async {
      if (call.method == 'launch') {
        launchedUrls.add((call.arguments as Map)['url'] as String);
      }
      return true;
    });
  });

  tearDown(() async {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      urlLauncherChannel,
      null,
    );
    await context.dispose();
  });

  Future<void> openDialog(WidgetTester tester) async {
    await tester.pumpTestWidget(
      context,
      Builder(
        builder: (buildContext) => TextButton(
          onPressed: () => showDialog(context: buildContext, builder: (_) => const ImmichAppBarDialog()),
          child: const Text('open'),
        ),
      ),
      overrides: [
        localeProvider.overrideWithValue(const Locale('en')),
        authProvider.overrideWith(TestAuthNotifier.new),
        readonlyModeProvider.overrideWith(TestReadOnlyModeNotifier.new),
      ],
    );

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
  }

  testWidgets('the GitHub link opens the source repository of this build', (tester) async {
    await openDialog(tester);

    await tester.tap(find.text('GitHub'));
    await tester.pumpAndSettle();

    expect(launchedUrls, ['https://github.com/allamiro/immich']);
  });

  for (final (window, expectedWidth) in [
    (const Size(675, 834), 475.0),
    (const Size(834, 1210), 560.0),
    (const Size(1376, 1032), 560.0),
  ]) {
    testWidgets('the dialog is $expectedWidth wide in a ${window.width} wide window', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = window;
      addTearDown(tester.view.reset);

      await openDialog(tester);

      final dialog = tester.getRect(
        find.descendant(of: find.byType(Dialog), matching: find.byType(SingleChildScrollView)),
      );
      expect(dialog.width, expectedWidth);
      expect(dialog.center.dx, window.width / 2);
    });
  }
}

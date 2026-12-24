import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/models/shared_link/shared_link.model.dart';
import 'package:immich_mobile/pages/library/shared_link/shared_link_edit.page.dart';
import 'package:immich_mobile/services/shared_link.service.dart';
import 'package:mocktail/mocktail.dart';

import 'presentation_context.dart';

class _MockSharedLinkService extends Mock implements SharedLinkService {}

const _shareChannel = MethodChannel('dev.fluttercommunity.plus/share');
const _link = SharedLink(
  id: 'link-1',
  title: 'INDIVIDUAL SHARE',
  allowDownload: true,
  allowUpload: false,
  thumbAssetId: 'asset-1',
  description: null,
  password: null,
  expiresAt: null,
  key: 'sample-key',
  showMetadata: true,
  type: SharedLinkSource.individual,
  slug: null,
);

void main() {
  late PresentationContext context;
  late List<MethodCall> shareCalls;

  setUp(() async {
    context = await PresentationContext.create();
    shareCalls = [];
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_shareChannel, (
      call,
    ) async {
      shareCalls.add(call);
      return 'dev.fluttercommunity.plus/share/unavailable';
    });
  });

  tearDown(() async {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(_shareChannel, null);
    await context.dispose();
  });

  testWidgets('sharing a new link tells the system where the share button is', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1210, 834);
    addTearDown(tester.view.reset);

    final sharedLinks = _MockSharedLinkService();
    when(
      () => sharedLinks.createSharedLink(
        showMeta: any(named: 'showMeta'),
        allowDownload: any(named: 'allowDownload'),
        allowUpload: any(named: 'allowUpload'),
        description: any(named: 'description'),
        password: any(named: 'password'),
        slug: any(named: 'slug'),
        albumId: any(named: 'albumId'),
        assetIds: any(named: 'assetIds'),
        expiresAt: any(named: 'expiresAt'),
      ),
    ).thenAnswer((_) async => _link);
    when(() => context.service.serverInfo.getServerConfig()).thenAnswer((_) async => null);

    await tester.pumpTestWidget(
      context,
      const SharedLinkEditPage(assetsList: ['asset-1']),
      overrides: [sharedLinkServiceProvider.overrideWithValue(sharedLinks)],
    );
    await tester.tap(find.text('Create link'));
    await tester.pumpAndSettle();

    final shareButton = find.widgetWithIcon(IconButton, Icons.share);
    await tester.tap(shareButton);
    await tester.pumpAndSettle();

    final arguments = shareCalls.single.arguments as Map;
    expect(arguments['text'], 'http://localhost:3000/share/sample-key');
    expect(
      (arguments['originX'], arguments['originY'], arguments['originWidth'], arguments['originHeight']),
      switch (tester.getRect(shareButton)) {
        final rect => (rect.left, rect.top, rect.width, rect.height),
      },
    );
  });
}

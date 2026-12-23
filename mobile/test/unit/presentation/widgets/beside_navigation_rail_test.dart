import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/presentation/widgets/sliver_app_bar/beside_navigation_rail.widget.dart';

void main() {
  const cutouts = EdgeInsets.only(left: 52, top: 24, right: 40, bottom: 16);

  Future<EdgeInsets> paddingBesideRail(WidgetTester tester, TextDirection direction) async {
    late EdgeInsets padding;
    await tester.pumpWidget(
      MediaQuery(
        data: const MediaQueryData(size: Size(914, 411), padding: cutouts, viewPadding: cutouts),
        child: Directionality(
          textDirection: direction,
          child: BesideNavigationRail(
            child: Builder(
              builder: (context) {
                padding = MediaQuery.paddingOf(context);
                return const SizedBox.shrink();
              },
            ),
          ),
        ),
      ),
    );
    return padding;
  }

  testWidgets('leaves the cutout on the rail side to the rail', (tester) async {
    expect(await paddingBesideRail(tester, TextDirection.ltr), cutouts.copyWith(left: 0));
    expect(await paddingBesideRail(tester, TextDirection.rtl), cutouts.copyWith(right: 0));
  });
}

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_ui/immich_ui.dart';

class _LargeTextGrowsLessScaler extends TextScaler {
  const _LargeTextGrowsLessScaler();

  @override
  double scale(double fontSize) => fontSize < 30 ? fontSize * 2 : fontSize;

  @override
  double get textScaleFactor => 2;
}

void main() {
  Future<double> labelWidth(WidgetTester tester, TextScaler textScaler) async {
    await tester.pumpWidget(
      MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(textScaler: textScaler),
          child: Center(
            child: ImmichColumnButton(icon: Icons.add, label: 'Remove from this very long album', onPressed: () {}),
          ),
        ),
      ),
    );
    return tester.getSize(find.byType(Text)).width;
  }

  testWidgets('gives the label more room when the text is larger', (tester) async {
    final regular = await labelWidth(tester, TextScaler.noScaling);
    final large = await labelWidth(tester, const _LargeTextGrowsLessScaler());

    expect(regular, lessThanOrEqualTo(90));
    expect(large, greaterThan(90));
    expect(large, lessThanOrEqualTo(180));
  });
}

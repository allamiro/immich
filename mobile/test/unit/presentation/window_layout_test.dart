import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/presentation/utils/window_layout.dart';

void main() {
  group('usesNavigationRail', () {
    for (final (name, window, expected) in const [
      ('phone upright', Size(412, 915), false),
      ('phone sideways', Size(915, 412), true),
      ('small phone sideways', Size(568, 320), true),
      ('tablet upright', Size(800, 1280), true),
      ('tablet sideways', Size(1280, 800), true),
      ('tablet app in a narrow split', Size(420, 800), false),
    ]) {
      test('$name: $expected', () => expect(usesNavigationRail(window), expected));
    }
  });

  group('timelineColumnCount', () {
    for (final (perRow, width, expected) in const [
      (4, 412.0, 4),
      (2, 412.0, 2),
      (6, 599.0, 6),
      (4, 704.0, 5),
      (4, 819.0, 5),
      (4, 1184.0, 8),
      (2, 1184.0, 4),
      (6, 1184.0, 12),
    ]) {
      test('$perRow per row at ${width.toInt()} dp shows $expected', () {
        expect(timelineColumnCount(perRow: perRow, width: width), expected);
      });
    }

    test('every step of the setting changes the grid on a tablet', () {
      for (final width in const [704.0, 1184.0]) {
        final counts = [for (var perRow = 2; perRow <= 6; perRow++) timelineColumnCount(perRow: perRow, width: width)];
        expect(counts.toSet(), hasLength(5));
      }
    });
  });

  test('albumColumnCount adds a column for every 320 dp', () {
    expect([300.0, 380.0, 672.0, 787.0, 1152.0].map(albumColumnCount), [1, 1, 2, 2, 3]);
  });
}

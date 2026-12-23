import 'dart:math' as math;

import 'package:flutter/widgets.dart';

const double kMediumWindowWidth = 600;
const double kExpandedContentWidth = 840;
const double kNavigationRailExtent = 96;
const double _albumRowMinWidth = 320;

bool usesNavigationRail(Size window) => window.width >= kMediumWindowWidth || window.width > window.height;

int timelineColumnCount({required int perRow, required double width}) =>
    math.max(perRow, (perRow * width / kMediumWindowWidth).round());

int albumColumnCount(double width) => math.max(1, width ~/ _albumRowMinWidth);

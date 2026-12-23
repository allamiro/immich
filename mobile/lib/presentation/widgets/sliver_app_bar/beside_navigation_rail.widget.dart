import 'package:flutter/material.dart';

class BesideNavigationRail extends StatelessWidget {
  final Widget child;

  const BesideNavigationRail({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    final isRailOnLeft = Directionality.of(context) == TextDirection.ltr;

    return MediaQuery.removePadding(
      context: context,
      removeLeft: isRailOnLeft,
      removeRight: !isRailOnLeft,
      child: child,
    );
  }
}

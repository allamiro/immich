import 'package:flutter/material.dart';
import 'package:flutter_svg/svg.dart';
import 'package:immich_mobile/extensions/build_context_extensions.dart';

class AppBarLogo extends StatelessWidget {
  static const double mediumWindowWidth = 600;
  static const double compactHeight = 24;
  static const double mediumHeight = 32;

  const AppBarLogo({super.key});

  @override
  Widget build(BuildContext context) => AnimatedOpacity(
    opacity: IconTheme.of(context).opacity ?? 1,
    duration: kThemeChangeDuration,
    child: SvgPicture.asset(
      context.isDarkTheme ? 'assets/immich-logo-inline-dark.svg' : 'assets/immich-logo-inline-light.svg',
      height: MediaQuery.sizeOf(context).width < mediumWindowWidth ? compactHeight : mediumHeight,
      alignment: AlignmentDirectional.centerStart,
      semanticsLabel: 'Allamiro Photos',
    ),
  );
}

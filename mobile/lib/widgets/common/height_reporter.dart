import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

class HeightReporter extends SingleChildRenderObjectWidget {
  final ValueChanged<double> onHeightChanged;

  const HeightReporter({super.key, required this.onHeightChanged, super.child});

  @override
  RenderObject createRenderObject(BuildContext context) => _RenderHeightReporter(onHeightChanged);

  @override
  void updateRenderObject(BuildContext context, covariant RenderObject renderObject) {
    (renderObject as _RenderHeightReporter).onHeightChanged = onHeightChanged;
  }
}

class _RenderHeightReporter extends RenderProxyBox {
  _RenderHeightReporter(this.onHeightChanged);

  ValueChanged<double> onHeightChanged;
  double? _reportedHeight;

  @override
  void performLayout() {
    super.performLayout();
    final height = size.height;
    if (height == _reportedHeight) {
      return;
    }
    _reportedHeight = height;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (attached) {
        onHeightChanged(height);
      }
    });
  }
}

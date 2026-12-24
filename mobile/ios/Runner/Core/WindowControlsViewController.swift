import Flutter
import UIKit

@objc(WindowControlsViewController)
final class WindowControlsViewController: FlutterViewController {
  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    keepContentBelowWindowControls()
  }

  private func keepContentBelowWindowControls() {
    guard #available(iOS 26.0, *), traitCollection.userInterfaceIdiom == .pad, let window = view.window else {
      return
    }

    let areaBelowControls = window.layoutGuide(for: .safeArea(cornerAdaptation: .vertical)).layoutFrame
    let controlsHeight = max(0, areaBelowControls.minY - window.safeAreaInsets.top)
    if additionalSafeAreaInsets.top != controlsHeight {
      additionalSafeAreaInsets.top = controlsHeight
    }
  }
}

import UIKit

extension UIView {
  /// True when a child takes a touch at `point`, which may lie outside these bounds when the view does not clip.
  func hasChildTakingTouch(at point: CGPoint, with event: UIEvent?) -> Bool {
    !clipsToBounds && subviews.contains { $0.hitTest(convert(point, to: $0), with: event) != nil }
  }
}

import UIKit

extension UIView {
  /// The child that takes a touch at `point`, also outside these bounds when the view does not clip, found in one search.
  func childTakingTouch(at point: CGPoint, with event: UIEvent?) -> UIView? {
    guard isUserInteractionEnabled, !isHidden, alpha > 0.01 else { return nil }
    guard !clipsToBounds || self.point(inside: point, with: event) else { return nil }
    for child in subviews.reversed() {
      if let hit = child.hitTest(convert(point, to: child), with: event) { return hit }
    }
    return nil
  }
}

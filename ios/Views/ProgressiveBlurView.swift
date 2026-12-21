// ProgressiveBlurView.swift
// React Native wrapper for VariableBlurView

import UIKit

@objc public class ProgressiveBlurView: UIView {

  private var variableBlurView: VariableBlurView?
  private var reduceTransparencyObserver: NSObjectProtocol?
  private var isBatchingUpdates = false
  private var hasPendingBatchUpdate = false

  // MARK: - Batched prop updates

  @objc public func beginBatchUpdate() {
    isBatchingUpdates = true
  }

  // Applies only when a setter ran, so a style-only update (an animated opacity) costs nothing.
  @objc public func endBatchUpdate() {
    isBatchingUpdates = false
    guard hasPendingBatchUpdate else { return }
    hasPendingBatchUpdate = false
    updateBlur()
  }

  @objc public var blurAmount: Double = 20.0 {
    didSet {
      updateBlur()
    }
  }

  @objc public var direction: String = "blurredTopClearBottom" {
    didSet {
      updateBlur()
    }
  }

  @objc public var startOffset: Double = 0.0 {
    didSet {
      updateBlur()
    }
  }

  @objc public var fadeCurve: String = "easeIn" {
    didSet {
      updateBlur()
    }
  }

  @objc public var blurTypeString: String = "regular" {
    didSet {
      updateBlur()
    }
  }

  @objc public var reducedTransparencyFallbackColor: UIColor = .white {
    didSet {
      updateBlur()
    }
  }

  /// The blurType material tint, drawn at full strength where the blur is strongest.
  @objc public var materialTint: UIColor? {
    didSet {
      updateBlur()
    }
  }

  public override init(frame: CGRect) {
    super.init(frame: frame)
    setupView()
    registerAccessibilityObserver()
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    setupView()
    registerAccessibilityObserver()
  }

  // React Native decides who takes a touch on the empty blur, so this view only passes on hits in its children.
  public override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    let hit = childTakingTouch(at: point, with: event)
    return hit === variableBlurView ? nil : hit
  }

  private func setupView() {
    variableBlurView?.removeFromSuperview()

    let blurStyle = blurStyleFromString(blurTypeString)
    let blurDirection = VariableBlurDirection(fromString: direction)

    let variableBlur = VariableBlurView(
      maxBlurRadius: CGFloat(blurAmount),
      direction: blurDirection,
      startOffset: CGFloat(startOffset),
      blurStyle: blurStyle,
      fadeCurve: VariableBlurFadeCurve(fromString: fadeCurve)
    )

    variableBlur.translatesAutoresizingMaskIntoConstraints = false
    variableBlur.isUserInteractionEnabled = false
    addSubview(variableBlur)

    NSLayoutConstraint.activate([
      variableBlur.topAnchor.constraint(equalTo: topAnchor),
      variableBlur.leadingAnchor.constraint(equalTo: leadingAnchor),
      variableBlur.trailingAnchor.constraint(equalTo: trailingAnchor),
      variableBlur.bottomAnchor.constraint(equalTo: bottomAnchor)
    ])

    self.variableBlurView = variableBlur
    variableBlur.setTint(materialTint)

    applyInterfaceStyle()
    updateAccessibilityFallback()
  }

  private func updateBlur() {
    if isBatchingUpdates {
      hasPendingBatchUpdate = true
      return
    }
    guard let variableBlurView = variableBlurView else {
      setupView()
      return
    }

    let blurStyle = blurStyleFromString(blurTypeString)
    let blurDirection = VariableBlurDirection(fromString: direction)

    variableBlurView.updateBlur(
      maxBlurRadius: CGFloat(blurAmount),
      direction: blurDirection,
      startOffset: CGFloat(startOffset),
      blurStyle: blurStyle,
      fadeCurve: VariableBlurFadeCurve(fromString: fadeCurve)
    )
    variableBlurView.setTint(materialTint)

    applyInterfaceStyle()
    updateAccessibilityFallback()
  }

  private func applyInterfaceStyle() {
    // Only the blur view takes the blur type's scheme, so React children keep the app's.
    variableBlurView?.overrideUserInterfaceStyle = interfaceStyleForBlurType(blurTypeString) ?? .unspecified
  }

  private func registerAccessibilityObserver() {
    reduceTransparencyObserver = NotificationCenter.default.addObserver(
      forName: UIAccessibility.reduceTransparencyStatusDidChangeNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.updateAccessibilityFallback()
    }
  }

  private func updateAccessibilityFallback() {
    guard let variableBlurView else { return }
    if UIAccessibility.isReduceTransparencyEnabled {
      variableBlurView.isHidden = true
      // The fallback stands in for the blur, so a zero amount draws nothing, as it does without Reduce Transparency.
      backgroundColor = blurAmount > 0 ? reducedTransparencyFallbackColor : .clear
    } else {
      variableBlurView.isHidden = false
      backgroundColor = .clear
    }
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      updateBlur()
    }
  }

  deinit {
    if let reduceTransparencyObserver {
      NotificationCenter.default.removeObserver(reduceTransparencyObserver)
    }
    variableBlurView?.removeFromSuperview()
    variableBlurView = nil
  }
}

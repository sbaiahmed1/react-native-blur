// VariableBlurView.swift
// Progressive/Variable Blur implementation based on VariableBlur library

import UIKit
import CoreImage.CIFilterBuiltins
import QuartzCore

public enum VariableBlurDirection: String {
  case blurredTopClearBottom
  case blurredBottomClearTop
  case blurredCenterClearTopAndBottom
  case blurredLeftToClearRight
  case blurredRightToClearLeft
  case blurredTopAndBottomClearCenter

  init(fromString string: String) {
    switch string.lowercased() {
    case "blurredbottomcleartop", "bottomtotop", "bottom":
      self = .blurredBottomClearTop
    case "blurredcentercleartopandbottom", "center":
      self = .blurredCenterClearTopAndBottom
    case "blurredlefttoclearright", "lefttoright", "left":
      self = .blurredLeftToClearRight
    case "blurredrighttoclearleft", "righttoleft", "right":
      self = .blurredRightToClearLeft
    case "blurredtopandbottomclearcenter", "edges":
      self = .blurredTopAndBottomClearCenter
    default:
      self = .blurredTopClearBottom
    }
  }
}

/// How the blur strength changes across the fade.
public enum VariableBlurFadeCurve: String {
  case easeIn
  case smooth

  init(fromString string: String) {
    self = string.lowercased() == "smooth" ? .smooth : .easeIn
  }

  /// The mask alpha at `t`, from 0 at the clear edge to 1 at the plateau.
  func alpha(_ t: CGFloat) -> CGFloat {
    switch self {
    case .easeIn: return pow(t, 3)
    case .smooth: return t * t * (3 - 2 * t)
    }
  }
}

/// Variable (gradient) blur backed by the private `CAFilter` `variableBlur`
/// type, which UIKit does not expose publicly.
///
/// RISK: this depends on private Core Animation API. It is reached by
/// class/selector name (assembled from reversed string literals) and applied
/// with KVC, all guarded so that if the private class/keys are unavailable the
/// view degrades gracefully to a uniform blur rather than crashing. Two things
/// to keep in mind:
///   - App Store review can flag private-API access; the string obfuscation
///     evades static symbol scanning and is itself a review-policy risk.
///   - A future OS release can rename the filter or reorder the effect view's
///     backdrop subviews, silently dropping the gradient (again, no crash).
/// If Apple ships a public variable-blur API, migrate to it and delete this.
open class VariableBlurView: UIVisualEffectView {

  private var maxBlurRadius: CGFloat = 20
  private var direction: VariableBlurDirection = .blurredTopClearBottom
  private var startOffset: CGFloat = 0
  private var fadeCurve: VariableBlurFadeCurve = .easeIn
  private var blurStyle: UIBlurEffect.Style = .regular
  private var cachedMask: (
    direction: VariableBlurDirection, startOffset: CGFloat, fadeCurve: VariableBlurFadeCurve, image: CGImage
  )?
  private var foregroundObserver: NSObjectProtocol?
  private var materialTint: UIColor?
  private let tintLayer = CALayer()
  private let tintMask = CALayer()

  public init(
    maxBlurRadius: CGFloat = 20,
    direction: VariableBlurDirection = .blurredTopClearBottom,
    startOffset: CGFloat = 0,
    blurStyle: UIBlurEffect.Style = .regular,
    fadeCurve: VariableBlurFadeCurve = .easeIn
  ) {
    self.maxBlurRadius = maxBlurRadius
    self.direction = direction
    self.startOffset = startOffset
    self.blurStyle = blurStyle
    self.fadeCurve = fadeCurve

    super.init(effect: UIBlurEffect(style: blurStyle))

    setupVariableBlur()
    registerForegroundObserver()
    registerForAppearanceChanges()
  }

  required public init?(coder: NSCoder) {
    super.init(coder: coder)
    setupVariableBlur()
    registerForegroundObserver()
    registerForAppearanceChanges()
  }

  // UIKit resets UIVisualEffectView's internal layer configuration when the
  // app returns from the background, which wipes the custom variableBlur
  // filter from the backdrop layer and restores the overlay subviews. Without
  // this, the view briefly shows the plain uniform blur on resume (issue
  // #111). Reapply before the first foreground frame is rendered.
  private func registerForegroundObserver() {
    foregroundObserver = NotificationCenter.default.addObserver(
      forName: UIApplication.willEnterForegroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.setupVariableBlur()
    }
  }

  // The tint layer holds a CGColor resolved for one appearance, so a light or dark switch resolves it again.
  private func registerForAppearanceChanges() {
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (self: Self, _: UITraitCollection) in
        self.reapplyAfterAppearanceChange()
      }
    }
  }

  open override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    if #available(iOS 17.0, *) { return }
    if traitCollection.hasDifferentColorAppearance(comparedTo: previousTraitCollection) {
      reapplyAfterAppearanceChange()
    }
  }

  // An adaptive UIBlurEffect (like .regular) rebuilds its material for the new
  // appearance: UIKit puts the overlay subviews back and drops the custom
  // filter, so the view drew a plain uniform blur after a light or dark
  // switch. Rebuilding also resolves the tint again. UIKit does this after the
  // trait callback, so the rebuild waits for the next main-queue turn.
  private func reapplyAfterAppearanceChange() {
    refreshTintColor()
    DispatchQueue.main.async { [weak self] in
      self?.setupVariableBlur()
    }
  }

  private func refreshTintColor() {
    guard let materialTint, tintLayer.superlayer != nil else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    tintLayer.backgroundColor = materialTint.resolvedColor(with: traitCollection).cgColor
    CATransaction.commit()
  }

  deinit {
    if let foregroundObserver {
      NotificationCenter.default.removeObserver(foregroundObserver)
    }
  }

  public func updateBlur(
    maxBlurRadius: CGFloat,
    direction: VariableBlurDirection,
    startOffset: CGFloat,
    blurStyle: UIBlurEffect.Style = .regular,
    fadeCurve: VariableBlurFadeCurve = .easeIn
  ) {
    self.maxBlurRadius = maxBlurRadius
    self.direction = direction
    self.startOffset = startOffset
    self.fadeCurve = fadeCurve
    // A new effect resets the backdrop layer, so it is assigned only when the style changes.
    if blurStyle != self.blurStyle {
      self.blurStyle = blurStyle
      self.effect = UIBlurEffect(style: blurStyle)
    }

    setupVariableBlur()
  }

  private func setupVariableBlur() {
    BlurDebugCounters.rebuild("VariableBlurView")
    // The tint follows a new direction or offset even when the private filter is missing.
    defer { applyTint() }
    // Creates filter via runtime reflection
    // This uses a private Core Animation filter called "variableBlur"
    let clsName = String("retliFAC".reversed()) // CAFilter
    guard let Cls = NSClassFromString(clsName) as? NSObject.Type else {
      print("[VariableBlur] Error: Can't find filter class")
      return
    }

    let selName = String(":epyThtiWretlif".reversed()) // filterWithType:
    guard let variableBlur = Cls.self.perform(
      NSSelectorFromString(selName),
      with: "variableBlur"
    )?.takeUnretainedValue() as? NSObject else {
      print("[VariableBlur] Error: Can't create variableBlur filter")
      return
    }

    let gradientImage = maskImage()

    variableBlur.setValue(maxBlurRadius, forKey: "inputRadius")
    variableBlur.setValue(gradientImage, forKey: "inputMaskImage")
    variableBlur.setValue(true, forKey: "inputNormalizeEdges")

    let backdropLayer = subviews.first?.layer
    backdropLayer?.filters = [variableBlur]

    // Hide the default visual effect view overlays
    for subview in subviews.dropFirst() {
      subview.alpha = 0
    }
  }

  /// Draws `color` above the blur, faded by the same mask as the blur radius. `nil` removes the tint.
  public func setTint(_ color: UIColor?) {
    materialTint = color
    applyTint()
  }

  // Re-adding the layer keeps it above effect subviews that UIKit adds back after a style change or a foreground return.
  private func applyTint() {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    defer { CATransaction.commit() }
    guard let materialTint else {
      tintLayer.removeFromSuperlayer()
      return
    }
    tintLayer.backgroundColor = materialTint.resolvedColor(with: traitCollection).cgColor
    tintLayer.opacity = tintOpacity
    tintMask.contents = maskImage()
    tintLayer.mask = tintMask
    tintLayer.frame = bounds
    tintMask.frame = tintLayer.bounds
    layer.addSublayer(tintLayer)
  }

  /// The tint fades in as the radius goes from 0 to `tintFullRadius`, so a view at 0 draws no tint, as on Android and web.
  private static let tintFullRadius: CGFloat = 10

  private var tintOpacity: Float {
    if maxBlurRadius.isNaN { return 1 }
    return Float(min(max(maxBlurRadius / Self.tintFullRadius, 0), 1))
  }

  open override func layoutSubviews() {
    super.layoutSubviews()
    guard tintLayer.superlayer != nil else { return }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    tintLayer.frame = bounds
    tintMask.frame = tintLayer.bounds
    CATransaction.commit()
  }

  open override func didMoveToWindow() {
    super.didMoveToWindow()
    guard let window, let backdropLayer = subviews.first?.layer else { return }

    // UIKit can strip the custom filter while the view is detached (or during
    // transitions). Reapply on window re-entry so the view is self-healing
    // even when used standalone, without the ProgressiveBlurView wrapper.
    setupVariableBlur()

    let newScale = window.traitCollection.displayScale
    let currentScale = backdropLayer.value(forKey: "scale") as? CGFloat

    // Only update scale if it actually changed to prevent unnecessary
    // recalculations during navigation gestures
    if currentScale != newScale {
      backdropLayer.setValue(newScale, forKey: "scale")
    }
  }

  // The mask depends only on direction, startOffset and fadeCurve, so it is drawn once for each set.
  private func maskImage() -> CGImage {
    if let cachedMask, cachedMask.direction == direction, cachedMask.startOffset == startOffset,
       cachedMask.fadeCurve == fadeCurve {
      return cachedMask.image
    }
    let image = makeGradientImage(startOffset: startOffset, direction: direction, fadeCurve: fadeCurve)
    cachedMask = (direction, startOffset, fadeCurve, image)
    return image
  }

  private func makeGradientImage(
    width: CGFloat = 100,
    height: CGFloat = 100,
    startOffset: CGFloat,
    direction: VariableBlurDirection,
    fadeCurve: VariableBlurFadeCurve
  ) -> CGImage {
    switch direction {
    case .blurredCenterClearTopAndBottom, .blurredTopAndBottomClearCenter:
      return makeCenterGradientImage(
        width: width,
        height: height,
        edgeOffset: startOffset,
        blurredEdges: direction == .blurredTopAndBottomClearCenter,
        fadeCurve: fadeCurve
      )
    case .blurredTopClearBottom, .blurredBottomClearTop, .blurredLeftToClearRight, .blurredRightToClearLeft:
      return makeEdgeGradientImage(
        width: width,
        height: height,
        startOffset: startOffset,
        direction: direction,
        fadeCurve: fadeCurve
      )
    }
  }

  /// Edge-direction mask: a fully-opaque plateau grows from the blurred edge
  /// (startOffset semantics shared with the Android and Web backends; before
  /// 6.0 iOS grew the fully-clear zone from the clear edge instead), and the
  /// fade zone applies an ease-in cubic to the mask alpha. The mask scales the
  /// blur *radius*, and even a small radius fraction already smears text, so a
  /// linear radius ramp reads as "everything blurred" the moment the fade
  /// starts. The cubic keeps the radius near zero through the first part of
  /// the fade, then rises into the plateau. Android 12+ places its bands on the same curve.
  /// `fadeCurve` `.smooth` uses t²(3 − 2t) instead.
  private func makeEdgeGradientImage(
    width: CGFloat = 100,
    height: CGFloat = 100,
    startOffset: CGFloat,
    direction: VariableBlurDirection,
    fadeCurve: VariableBlurFadeCurve
  ) -> CGImage {
    let offset = max(0, min(1, startOffset))
    let fade = 1 - offset
    let steps = 12

    // Gradient locations run bottom (0) to top (1) of the rendered mask, or left (0) to right (1).
    var locations: [CGFloat] = []
    var alphas: [CGFloat] = []
    let horizontal = direction == .blurredLeftToClearRight || direction == .blurredRightToClearLeft

    if direction == .blurredBottomClearTop || direction == .blurredLeftToClearRight {
      // Plateau at location 0, easing to clear at the far edge.
      locations.append(0)
      alphas.append(1)
      for k in 0...steps {
        let t = CGFloat(k) / CGFloat(steps)
        locations.append(offset + fade * t)
        alphas.append(fadeCurve.alpha(1 - t))
      }
    } else {
      // Clear at location 0, easing up into the plateau at the far edge.
      for k in 0...steps {
        let t = CGFloat(k) / CGFloat(steps)
        locations.append(fade * t)
        alphas.append(fadeCurve.alpha(t))
      }
      locations.append(1)
      alphas.append(1)
    }

    let colorSpace = CGColorSpaceCreateDeviceRGB()
    var components: [CGFloat] = []
    for alpha in alphas {
      components.append(contentsOf: [0, 0, 0, alpha])
    }

    guard let context = CGContext(
      data: nil,
      width: Int(width),
      height: Int(height),
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ), let gradient = CGGradient(
      colorSpace: colorSpace,
      colorComponents: components,
      locations: locations,
      count: locations.count
    ) else {
      return makeFallbackMask(width: width, height: height)
    }

    context.drawLinearGradient(
      gradient,
      start: CGPoint(x: 0, y: 0),
      end: horizontal ? CGPoint(x: width, y: 0) : CGPoint(x: 0, y: height),
      options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
    )

    return context.makeImage() ?? makeFallbackMask(width: width, height: height)
  }

  private func makeCenterGradientImage(
    width: CGFloat = 100,
    height: CGFloat = 100,
    edgeOffset: CGFloat,
    blurredEdges: Bool = false,
    fadeCurve: VariableBlurFadeCurve
  ) -> CGImage {
    // Same geometry as the Android backend: a clear inset of `edgeOffset` at
    // each edge, an eased 20% fade band, and a solid plateau between
    // [offset + 0.2, 0.8 - offset]. The clamp also matches Android's — at 0.3
    // the plateau collapses to the center line. (Previously iOS ramped to a
    // point-peak at the center with no plateau.)
    // With blurredEdges the mask is mirrored: a blurred plateau of `edgeOffset` at each edge, clear in the middle.
    let startEdge = max(min(edgeOffset, 0.3), blurredEdges ? 0 : 0.01)
    let outer: CGFloat = blurredEdges ? 1 : 0
    let steps = 8
    // The rise from clear into the plateau. The default keeps t * t * t, as before.
    let rise: (CGFloat) -> CGFloat = fadeCurve == .easeIn ? { t in t * t * t } : fadeCurve.alpha

    var locations: [CGFloat] = [0]
    var alphas: [CGFloat] = [outer]
    for k in 0...steps {
      let t = CGFloat(k) / CGFloat(steps)
      locations.append(startEdge + 0.2 * t)
      alphas.append(blurredEdges ? fadeCurve.alpha(1 - t) : rise(t))
    }
    for k in 0...steps {
      let t = CGFloat(k) / CGFloat(steps)
      locations.append((0.8 - startEdge) + 0.2 * t)
      alphas.append(blurredEdges ? rise(t) : fadeCurve.alpha(1 - t))
    }
    locations.append(1)
    alphas.append(outer)

    let colorSpace = CGColorSpaceCreateDeviceRGB()
    var components: [CGFloat] = []
    for alpha in alphas {
      components.append(contentsOf: [0, 0, 0, alpha])
    }

    guard let context = CGContext(
      data: nil,
      width: Int(width),
      height: Int(height),
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ), let gradient = CGGradient(
      colorSpace: colorSpace,
      colorComponents: components,
      locations: locations,
      count: locations.count
    ) else {
      return makeFallbackMask(width: width, height: height)
    }

    context.drawLinearGradient(
      gradient,
      start: CGPoint(x: 0, y: 0),
      end: CGPoint(x: 0, y: height),
      options: []
    )

    return context.makeImage() ?? makeFallbackMask(width: width, height: height)
  }

  private func makeFallbackMask(width: CGFloat, height: CGFloat) -> CGImage {
    let fallback = CIFilter.smoothLinearGradient()
    fallback.color0 = CIColor.black
    fallback.color1 = CIColor.clear
    fallback.point0 = CGPoint(x: 0, y: height)
    fallback.point1 = CGPoint(x: 0, y: height / 2)

    if let output = fallback.outputImage,
       let cg = CIContext().createCGImage(
         output,
         from: CGRect(x: 0, y: 0, width: width, height: height)
       ) {
      return cg
    }

    // Last-resort solid mask (fully opaque) to avoid crash loops
    let colorSpace = CGColorSpaceCreateDeviceGray()
    let bitmapInfo = CGImageAlphaInfo.none.rawValue
    guard let context = CGContext(
      data: nil,
      width: Int(max(width, 1)),
      height: Int(max(height, 1)),
      bitsPerComponent: 8,
      bytesPerRow: 0,
      space: colorSpace,
      bitmapInfo: bitmapInfo
    ) else {
      // Should never happen; return a 1x1 opaque pixel
      return CGImage(
        width: 1,
        height: 1,
        bitsPerComponent: 8,
        bitsPerPixel: 8,
        bytesPerRow: 1,
        space: colorSpace,
        bitmapInfo: CGBitmapInfo(rawValue: bitmapInfo),
        provider: CGDataProvider(data: Data([0xFF]) as CFData)!,
        decode: nil,
        shouldInterpolate: false,
        intent: .defaultIntent
      )!
    }

    context.setFillColor(CGColor(gray: 0, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    return context.makeImage()!
  }
}

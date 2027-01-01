// BlurStyleHelpers.swift

import UIKit

// MARK: - Style Mapping Helper Functions

/// Maps string blur style names to UIBlurEffect.Style values
func blurStyleFromString(_ styleString: String) -> UIBlurEffect.Style {
  switch styleString {
  case "xlight":
    return .extraLight
  case "light":
    return .light
  case "dark":
    return .dark
  case "extraDark":
    return .systemThickMaterialDark
  case "regular":
    return .regular
  case "prominent":
    return .prominent
  case "systemUltraThinMaterial":
    return .systemUltraThinMaterial
  case "systemThinMaterial":
    return .systemThinMaterial
  case "systemMaterial":
    return .systemMaterial
  case "systemThickMaterial":
    return .systemThickMaterial
  case "systemChromeMaterial":
    return .systemChromeMaterial
  case "systemUltraThinMaterialLight":
    return .systemUltraThinMaterialLight
  case "systemThinMaterialLight":
    return .systemThinMaterialLight
  case "systemMaterialLight":
    return .systemMaterialLight
  case "systemThickMaterialLight":
    return .systemThickMaterialLight
  case "systemChromeMaterialLight":
    return .systemChromeMaterialLight
  case "systemUltraThinMaterialDark":
    return .systemUltraThinMaterialDark
  case "systemThinMaterialDark":
    return .systemThinMaterialDark
  case "systemMaterialDark":
    return .systemMaterialDark
  case "systemThickMaterialDark":
    return .systemThickMaterialDark
  case "systemChromeMaterialDark":
    return .systemChromeMaterialDark
  default:
    return .extraLight
  }
}

/// Determines the fixed interface style for a blur type to prevent system adaptation.
/// Returns nil for ambiguous styles that should inherit from the system.
func interfaceStyleForBlurType(_ styleString: String) -> UIUserInterfaceStyle? {
  switch styleString {
  case "xlight", "light",
       "systemUltraThinMaterialLight", "systemThinMaterialLight",
       "systemMaterialLight", "systemThickMaterialLight", "systemChromeMaterialLight":
    return .light
  case "dark", "extraDark",
       "systemUltraThinMaterialDark", "systemThinMaterialDark",
       "systemMaterialDark", "systemThickMaterialDark", "systemChromeMaterialDark":
    return .dark
  default:
    return nil
  }
}

// MARK: - Vibrancy Style Mapping

/// Maps string vibrancy style names to UIVibrancyEffectStyle values.
/// Returns nil for "none", which keeps the default vibrancy of the blur effect.
func vibrancyStyleFromString(_ styleString: String) -> UIVibrancyEffectStyle? {
  switch styleString {
  case "label":
    return .label
  case "secondaryLabel":
    return .secondaryLabel
  case "tertiaryLabel":
    return .tertiaryLabel
  case "quaternaryLabel":
    return .quaternaryLabel
  case "fill":
    return .fill
  case "secondaryFill":
    return .secondaryFill
  case "tertiaryFill":
    return .tertiaryFill
  case "separator":
    return .separator
  default:
    return nil
  }
}

// MARK: - Blur Amount Mapping

/// Maps blur amount (0-100) to proper blur intensity using UIViewPropertyAnimator approach
func mapBlurAmountToIntensity(_ amount: Double) -> Double {
  let clampedAmount = max(0.0, min(100.0, amount))

  // Map 0-100 to 0-1.0 intensity for smooth progression
  return clampedAmount / 100.0
}

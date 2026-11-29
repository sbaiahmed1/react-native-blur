// PrivateApiSupport.swift

import Foundation

/// Whether this build contains the private variable blur filter, which `REACT_NATIVE_BLUR_NO_PRIVATE_API` compiles out.
enum PrivateApiSupport {
  #if REACT_NATIVE_BLUR_NO_PRIVATE_API
  static let compiledIn = false
  #else
  static let compiledIn = true

  /// Whether Core Animation can make the private filter `type`.
  static func hasFilter(ofType type: String) -> Bool {
    guard let filterClass = NSClassFromString(String("retliFAC".reversed())) as? NSObject.Type else { return false }
    let make = NSSelectorFromString(String(":epyThtiWretlif".reversed()))
    guard filterClass.responds(to: make),
          filterClass.perform(make, with: type)?.takeUnretainedValue() != nil else { return false }
    // Releases before iOS 27 can no longer rename the type, and their list is untested.
    guard #available(iOS 27.0, *) else { return true }
    // Core Animation makes a filter that draws nothing for a type it does not list.
    let list = NSSelectorFromString(String("sepyTretlif".reversed()))
    guard filterClass.responds(to: list),
          let types = filterClass.perform(list)?.takeUnretainedValue() as? [String] else { return true }
    return types.contains(type)
  }
  #endif
}

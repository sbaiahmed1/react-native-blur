package com.sbaiahmed1.reactnativeblur

import android.os.Build
import android.util.Log
import android.view.View
import androidx.annotation.RequiresApi

internal enum class SourceKind { PLATFORM, BEHIND, SOFTWARE, NONE }

/** Picks the backdrop source of a host: Android's own backdrop in the activity window, the views behind it by reference, or the software capture when their nodes cannot be read. A host with a fallback color uses only the first. */
internal object BackdropSources {
  fun kind(
    platform: Boolean,
    activityWindow: Boolean,
    nodeAccess: () -> Boolean,
    fallbackColor: Boolean = false
  ): SourceKind =
    when {
      platform && activityWindow -> SourceKind.PLATFORM
      fallbackColor -> SourceKind.NONE
      nodeAccess() -> SourceKind.BEHIND
      else -> SourceKind.SOFTWARE
    }

  /** Whether a host with a fallback color draws it instead of the blur and its tint. */
  fun drawsFallback(wantsBlur: Boolean, hardwareCanvas: Boolean, platform: Boolean, awaitsPlatform: () -> Boolean): Boolean =
    when {
      !wantsBlur -> false
      // Android draws no backdrop on a software canvas, such as the one of a software layer.
      !hardwareCanvas -> true
      platform -> false
      // The first draw can come before the source is picked. The color would flash in a view that Android is about to blur.
      else -> !awaitsPlatform()
    }

  fun resolve(host: BackdropHostView): BackdropSource? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return SoftwareSource.forHost(host)
    val platform = host.allowsPlatformBackdrop && PlatformBackdropApi.available
    val activityWindow = platform && inActivityWindow(host)
    val kind = kind(platform, activityWindow, { RenderNodeAccess.available }, host.hasFallbackColor)
    if (Log.isLoggable(TAG, Log.DEBUG)) Log.d(TAG, "${host.javaClass.simpleName} uses $kind")
    return when (kind) {
      SourceKind.PLATFORM -> PlatformSource.forHost(host)
      SourceKind.BEHIND -> BehindSource.forHost(host)
      SourceKind.SOFTWARE -> SoftwareSource.forHost(host)
      SourceKind.NONE -> null
    }
  }

  /** True while Android's own backdrop works for [host] where it is now. */
  @RequiresApi(Build.VERSION_CODES.S)
  fun canUsePlatform(host: BackdropHostView): Boolean =
    host.allowsPlatformBackdrop && PlatformBackdropApi.available && inActivityWindow(host)

  // A Modal or other dialog has its own window, which the platform backdrop cannot cross.
  private fun inActivityWindow(host: View): Boolean = host.rootView === CaptureRoots.activityDecor(host)

  private const val TAG = "RNBackdrop"
}

/** View px per backdrop px, per kind of host. */
internal object BackdropScale {
  const val BLUR = 8
  const val GLASS = 2
  const val PROGRESSIVE = 2
}

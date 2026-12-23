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
    openLayer: Boolean = false,
    fallbackColor: Boolean = false
  ): SourceKind =
    when {
      platform && activityWindow && !openLayer -> SourceKind.PLATFORM
      fallbackColor -> SourceKind.NONE
      nodeAccess() -> SourceKind.BEHIND
      else -> SourceKind.SOFTWARE
    }

  fun resolve(host: BackdropHostView): BackdropSource? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return SoftwareSource.forHost(host)
    val platform = host.allowsPlatformBackdrop && PlatformBackdropApi.available
    val activityWindow = platform && inActivityWindow(host)
    // Android's backdrop reads the nearest open layer, so a layer on the way to the window would hide what is behind it.
    val openLayer = activityWindow && hasOpenLayer(host)
    val kind = kind(platform, activityWindow, { RenderNodeAccess.available }, openLayer, host.hasFallbackColor)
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
  fun canUsePlatform(host: BackdropHostView): Boolean = allowsPlatform(host) && !hasOpenLayer(host)

  /** True while only a view above [host] that draws into its own layer keeps it off Android's own backdrop. */
  @RequiresApi(Build.VERSION_CODES.S)
  fun isBlockedByLayer(host: BackdropHostView): Boolean = allowsPlatform(host) && hasOpenLayer(host)

  @RequiresApi(Build.VERSION_CODES.S)
  private fun allowsPlatform(host: BackdropHostView): Boolean =
    host.allowsPlatformBackdrop && PlatformBackdropApi.available && inActivityWindow(host)

  // A Modal or other dialog has its own window, which the platform backdrop cannot cross.
  private fun inActivityWindow(host: View): Boolean = host.rootView === CaptureRoots.activityDecor(host)

  // Whether [host] or a view above it draws into its own layer, checked when the source is picked.
  private fun hasOpenLayer(host: View): Boolean {
    var view: View? = host
    while (view != null) {
      if (view.layerType != View.LAYER_TYPE_NONE) return true
      view = view.parent as? View
    }
    return false
  }

  private const val TAG = "RNBackdrop"
}

/** View px per backdrop px, per kind of host. */
internal object BackdropScale {
  const val BLUR = 8
  const val GLASS = 2
  const val PROGRESSIVE = 2
}

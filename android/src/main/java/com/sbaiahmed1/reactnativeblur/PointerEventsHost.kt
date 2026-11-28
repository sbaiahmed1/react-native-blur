package com.sbaiahmed1.reactnativeblur

import android.view.View
import com.facebook.react.uimanager.PointerEvents
import com.facebook.react.uimanager.ReactPointerEventsView
import com.facebook.react.uimanager.ReactStylesDiffMap
import com.facebook.react.uimanager.ViewProps

/** A blur or glass view whose pointerEvents React Native's touch handling reads. */
internal interface PointerEventsHost : ReactPointerEventsView {
  override var pointerEvents: PointerEvents
}

/** Stores pointerEvents from a props update, since the generated delegates do not pass it on. */
internal fun applyPointerEvents(view: View, props: ReactStylesDiffMap) {
  if (!props.hasKey(ViewProps.POINTER_EVENTS)) return
  (view as? PointerEventsHost)?.pointerEvents =
    PointerEvents.parsePointerEvents(props.getString(ViewProps.POINTER_EVENTS))
}

/** True when native touches must not reach the children, as a React Native view intercepts them. */
internal fun PointerEventsHost.keepsTouchesFromChildren(): Boolean =
  !PointerEvents.canChildrenBeTouchTarget(pointerEvents)

/** True when the view itself may take a native touch. */
internal fun PointerEventsHost.takesTouches(): Boolean = PointerEvents.canBeTouchTarget(pointerEvents)

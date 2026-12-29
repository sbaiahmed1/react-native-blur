import React, { forwardRef, memo, useCallback, useRef } from 'react';
import { View } from 'react-native';
import type { LiquidGlassContainerProps } from './LiquidGlassContainer';
import { GlassGroupContext, useGlassGroup } from './glassGroupLayers.web';
import { useGlassRoute } from './glassSupport.web';

export type { LiquidGlassContainerProps } from './LiquidGlassContainer';

/** Ref to the root view of the web liquid glass container. */
export type LiquidGlassContainerRef = React.ComponentRef<typeof View>;

/**
 * Web implementation of LiquidGlassContainer.
 *
 * Where LiquidGlassView draws a refracting lens (Chromium), the glass views
 * inside that come close flow into one shape, as iOS 26's
 * UIGlassContainerEffect joins them: one outline, one lens, one rim light and
 * one shadow, following the views when they move. Two views start to reach
 * for each other at about three quarters of `spacing`, and with `spacing` 0
 * nothing merges. Glass views of different `glassType` do not merge with each
 * other, and neither do views on two sides of something that clips or fades
 * its content.
 *
 * Everywhere else, and during server-side rendering, the container is a plain
 * View and each glass view draws its own glass.
 */
const LiquidGlassContainerComponent = forwardRef<
  LiquidGlassContainerRef,
  LiquidGlassContainerProps
>(({ spacing = 0, style, children, ...rest }, forwardedRef) => {
  const route = useGlassRoute();
  const hostRef = useRef<LiquidGlassContainerRef | null>(null);
  const setRef = useCallback(
    (value: LiquidGlassContainerRef | null) => {
      hostRef.current = value;
      if (typeof forwardedRef === 'function') forwardedRef(value);
      else if (forwardedRef) forwardedRef.current = value;
    },
    [forwardedRef]
  );
  const group = useGlassGroup(hostRef, route === 'backdrop', spacing);

  return (
    <View ref={setRef} style={style} {...rest}>
      {/* Always here, so the children keep their place when the group appears. */}
      <GlassGroupContext.Provider value={group}>
        {children}
      </GlassGroupContext.Provider>
    </View>
  );
});

LiquidGlassContainerComponent.displayName = 'LiquidGlassContainer';

export const LiquidGlassContainer: React.NamedExoticComponent<
  LiquidGlassContainerProps & React.RefAttributes<LiquidGlassContainerRef>
> = memo(LiquidGlassContainerComponent);

export default LiquidGlassContainer;

import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import { FALLBACK_BLUR_AMOUNT } from './colorUtils';
import type { GlassRoute } from './glassSupport.web';
import type { GlassLook } from './glassLook';
import { materialFor } from './materials';
import type { MaterialScheme } from './materials';
import { blurLayerStyle, useBackdropFilterSupport } from './webBlurUtils';
import type { WebBlurStyle } from './webBlurUtils';

export interface GlassBackdropProps {
  /** How this browser draws glass. */
  route: GlassRoute;
  look: GlassLook;
  scheme: MaterialScheme;
  /** The id of the lens filter in the page, or null while there is none. */
  filterId: string | null;
  /** The corner radii of the glass, so the layer clips to the same outline. */
  radii: ViewStyle;
}

/**
 * The bottom layer of a piece of glass: what is behind it, as the glass shows
 * it. Each route draws it its own way, and every other layer of the glass
 * (tint, rim light, children) is the same on all of them.
 *
 * - `backdrop`: the lens filter, a blur and a saturation boost run as one
 *   `backdrop-filter` under the glass's own veil.
 * - `none`: the fallback, a strong "regular" blur as on Android and older iOS.
 */
export const GlassBackdrop = memo(function GlassBackdrop({
  route,
  look,
  scheme,
  filterId,
  radii,
}: GlassBackdropProps) {
  const hasBackdropFilter = useBackdropFilterSupport();
  const style = useMemo(() => {
    let layer: WebBlurStyle;
    if (route === 'backdrop') {
      const blur = `blur(${look.blur}px) saturate(${look.saturation})`;
      // Before the filter is in the page the glass is flat, never unblurred.
      const filter = filterId ? `url(#${filterId}) ${blur}` : blur;
      layer = {
        backgroundColor: look.veil[scheme],
        backdropFilter: filter,
        WebkitBackdropFilter: filter,
      };
    } else {
      layer = blurLayerStyle(
        materialFor('regular', scheme),
        FALLBACK_BLUR_AMOUNT,
        hasBackdropFilter
      );
    }
    return [StyleSheet.absoluteFill, styles.layer, layer, radii];
  }, [route, look, scheme, filterId, hasBackdropFilter, radii]);
  return <View style={style} />;
});

const styles = StyleSheet.create({
  layer: {
    pointerEvents: 'none',
  },
});

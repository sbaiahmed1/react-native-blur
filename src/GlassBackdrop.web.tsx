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
  /**
   * An image whose alpha is the outline of the glass, as a CSS `url()`, for
   * glass that is not a rounded rectangle.
   */
  mask?: string;
  /**
   * Where the mask image sits in the layer, in px from its top left corner.
   * Without it the image is stretched over the layer.
   */
  maskBox?: GlassMaskBox;
}

/** A box inside the backdrop layer, in px. */
export interface GlassMaskBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The web-only CSS that fits a mask image to its layer. */
type MaskStyle = WebBlurStyle & {
  maskSize?: string;
  WebkitMaskSize?: string;
  maskPosition?: string;
  WebkitMaskPosition?: string;
  maskRepeat?: string;
  WebkitMaskRepeat?: string;
};

const maskStyle = (mask: string, box: GlassMaskBox | undefined): MaskStyle => {
  const size = box ? `${box.width}px ${box.height}px` : '100% 100%';
  const position = box ? `${box.left}px ${box.top}px` : '0 0';
  return {
    maskImage: mask,
    WebkitMaskImage: mask,
    maskSize: size,
    WebkitMaskSize: size,
    maskPosition: position,
    WebkitMaskPosition: position,
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
  };
};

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
  mask,
  maskBox,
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
    return [
      StyleSheet.absoluteFill,
      styles.layer,
      layer,
      radii,
      mask ? maskStyle(mask, maskBox) : null,
    ];
  }, [route, look, scheme, filterId, hasBackdropFilter, radii, mask, maskBox]);
  return <View style={style} />;
});

const styles = StyleSheet.create({
  layer: {
    pointerEvents: 'none',
  },
});

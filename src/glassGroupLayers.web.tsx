/**
 * The React side of merging: how a LiquidGlassContainer hands its GlassGroup
 * to the glass views under it, and the layers a merged shape is drawn with.
 */
import {
  createContext,
  createElement,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { CSSProperties, ReactElement, RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import { GlassBackdrop } from './GlassBackdrop.web';
import type { DomCanvas, DomElement } from './glassDom.web';
import { GlassGroup, paintImage } from './glassGroup.web';
import type { LensShape } from './glassLens';
import type { GlassLook } from './glassLook';
import { useGlassRoute } from './glassSupport.web';
import type { GlassRoute } from './glassSupport.web';
import type { UnionBox } from './glassUnion';
import { useMaterialScheme } from './useMaterialScheme.web';

/** The group of the LiquidGlassContainer above, or null where glass does not merge. */
export const GlassGroupContext = createContext<GlassGroup | null>(null);

/**
 * The group a LiquidGlassContainer gives its glass views, once the container
 * is on the page. Null on the `none` route, during server-side rendering and
 * for the first client render.
 */
export function useGlassGroup(
  ref: RefObject<unknown>,
  route: GlassRoute,
  spacing: number
): GlassGroup | null {
  const [group, setGroup] = useState<GlassGroup | null>(null);
  const spacingRef = useRef(spacing);
  spacingRef.current = spacing;
  useEffect(() => {
    const element = ref.current as DomElement | null;
    if (
      route === 'none' ||
      !element ||
      typeof element.addEventListener !== 'function'
    ) {
      setGroup(null);
      return undefined;
    }
    const next = new GlassGroup(route);
    next.setSpacing(spacingRef.current);
    const detach = next.attach(element);
    setGroup(next);
    return detach;
  }, [ref, route]);
  useEffect(() => {
    group?.setSpacing(spacing);
  }, [group, spacing]);
  return group;
}

const NO_RADII: ViewStyle = {};
const noGroup = () => () => {};
const notMerged = () => false;
const noCluster = () => null;

const place = (box: UnionBox): CSSProperties => ({
  position: 'absolute',
  left: box.x,
  top: box.y,
  width: box.width,
  height: box.height,
  pointerEvents: 'none',
});

/**
 * The layers of the merged shape a piece is the first of. Nothing for any
 * other piece. It only renders in a browser, once the group has measured.
 */
const GlassGroupLayers = memo(function GlassGroupLayers({
  group,
  token,
}: {
  group: GlassGroup;
  token: object;
}) {
  const cluster = useSyncExternalStore(
    group.subscribe,
    () => group.clusterOf(token),
    noCluster
  );
  const route = useGlassRoute();
  const scheme = useMaterialScheme();
  const lightRef = useRef<DomCanvas | null>(null);
  const shadowRef = useRef<DomCanvas | null>(null);
  // Drawn in the same frame as the new lens filter and mask are set.
  useLayoutEffect(() => {
    if (!cluster) return;
    paintImage(shadowRef.current, cluster.shadow);
    paintImage(lightRef.current, cluster.light);
  }, [cluster]);
  const css = useMemo(() => {
    if (!cluster) return null;
    const { backdrop, layer, around } = cluster;
    // The shadow canvas shows around the box of the glass only. The part of
    // the shadow inside that box is on the light canvas, cut along the glass.
    // A mask with the outline taken out of it would do both, but Safari
    // draws such a mask wrongly on a canvas added after the page has loaded.
    const left = layer.x - around.x;
    const top = layer.y - around.y;
    const right = left + layer.width;
    const bottom = top + layer.height;
    const shadow: CSSProperties = {
      ...place(around),
      clipPath:
        `polygon(evenodd, 0 0, ${around.width}px 0, ${around.width}px ${around.height}px, ` +
        `0 ${around.height}px, 0 0, ${left}px ${top}px, ${right}px ${top}px, ` +
        `${right}px ${bottom}px, ${left}px ${bottom}px, ${left}px ${top}px)`,
    };
    return {
      shadow,
      light: place(layer),
      backdrop: {
        left: backdrop.x,
        top: backdrop.y,
        width: backdrop.width,
        height: backdrop.height,
      } as ViewStyle,
      maskBox: {
        left: layer.x - backdrop.x,
        top: layer.y - backdrop.y,
        width: layer.width,
        height: layer.height,
      },
    };
  }, [cluster]);
  if (!cluster || !css) return null;
  return (
    <>
      {/* The backdrop layer comes first: on the mirror route it copies what
          is drawn before it, and the shadow is not behind the glass. No
          filter, opacity, mask or clip on this wrapper either: the layer
          inside must read what is behind the container. */}
      <View style={[styles.layer, css.backdrop]}>
        <GlassBackdrop
          route={route}
          look={cluster.look}
          scheme={scheme}
          filterId={cluster.filterId}
          radii={NO_RADII}
          mask={cluster.mask}
          maskBox={css.maskBox}
        />
      </View>
      {createElement('canvas', { ref: shadowRef, style: css.shadow })}
      {createElement('canvas', { ref: lightRef, style: css.light })}
    </>
  );
});

/** What a LiquidGlassView draws differently inside a LiquidGlassContainer. */
export interface GlassGroupPiece {
  /** True while the container draws this piece's glass as part of a merged shape. */
  merged: boolean;
  /** The layers of the merged shape, to render just before the piece's own view. */
  layers: ReactElement | null;
}

/**
 * Joins the LiquidGlassContainer above, if there is one that merges glass.
 * `shape` is the measured piece, null while it must not take part.
 */
export function useGlassGroupPiece(
  ref: RefObject<unknown>,
  shape: LensShape | null,
  look: GlassLook,
  tintColor: unknown,
  tintOpacity: number
): GlassGroupPiece {
  const group = useContext(GlassGroupContext);
  const tokenRef = useRef<object | null>(null);
  tokenRef.current ??= {};
  const token = tokenRef.current;
  const tint =
    typeof tintColor === 'string' &&
    !/^(|clear|transparent)$/i.test(tintColor.trim())
      ? tintColor
      : null;
  const tintStrength =
    Math.min(Math.max(tintOpacity, 0), 1) * look.tintStrength || 0;
  useEffect(() => {
    const element = ref.current as DomElement | null;
    if (!group || !shape || !element) return undefined;
    return group.add(token, { element, shape, look, tint, tintStrength });
  }, [group, ref, token, shape, look, tint, tintStrength]);
  const merged = useSyncExternalStore(
    group ? group.subscribe : noGroup,
    group ? () => group.isMerged(token) : notMerged,
    notMerged
  );
  const layers = useMemo(
    () => (group ? <GlassGroupLayers group={group} token={token} /> : null),
    [group, token]
  );
  return { merged, layers };
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    pointerEvents: 'none',
  },
});

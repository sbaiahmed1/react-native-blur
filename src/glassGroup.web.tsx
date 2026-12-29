/**
 * Merging on the web: the LiquidGlassView children of a LiquidGlassContainer
 * that come within its `spacing` of each other are drawn as one piece of
 * glass, as UIGlassContainerEffect does on iOS 26.
 *
 * The container holds a GlassGroup. Every LiquidGlassView under it joins the
 * group, which measures where the pieces are on the page and sorts them into
 * the shapes they form. A piece on its own keeps drawing its own glass. The
 * pieces of a merged shape stop drawing their backdrop, tint, rim light and
 * shadow, and the first of them draws one set of layers for the whole shape,
 * just under itself: the backdrop through one lens filter and an outline mask,
 * and over it an image of the tints, the rim light and the shadow.
 */
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactElement, RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ViewStyle } from 'react-native';
import { GlassBackdrop } from './GlassBackdrop.web';
import { dom } from './glassDom.web';
import type { DomCanvas, DomElement } from './glassDom.web';
import { acquireMapFilter } from './glassFilter.web';
import type { LensFilterHandle } from './glassFilter.web';
import { lensScale } from './glassLens';
import type { LensShape } from './glassLens';
import type { GlassLook } from './glassLook';
import { useGlassRoute } from './glassSupport.web';
import {
  MERGE_SMOOTHING,
  clusterPieces,
  growBox,
  parseColor,
  parseShadows,
  shadowReach,
  unionDepth,
  unionExtent,
  unionField,
  unionKey,
  unionMap,
  unionMask,
  unionSurface,
} from './glassUnion';
import type {
  UnionColor,
  UnionField,
  UnionImage,
  UnionPiece,
  UnionShadow,
} from './glassUnion';
import { useMaterialScheme } from './useMaterialScheme.web';
import type { WebBlurStyle } from './webBlurUtils';

/** Frames without a change after which a group stops measuring every frame. */
const SETTLE_FRAMES = 30;
/** How often a settled group looks for pieces that moved without telling, in ms. */
const IDLE_INTERVAL = 250;
/** Above this many cells the merged shape is worked out on a coarser grid. */
const FIELD_CELLS = 160_000;
/** The most pixels the mask or the surface image of one shape may have. */
const IMAGE_PIXELS = 1_500_000;
/** How many finished shapes keep their images, so a layout seen before is not drawn again. */
const IMAGE_CACHE_SIZE = 32;

/** What a LiquidGlassView tells its container about itself. */
export interface GlassPieceInfo {
  element: DomElement;
  /** The size and corner radii of the piece as laid out. */
  shape: LensShape;
  look: GlassLook;
  /** `glassTintColor` as CSS, or null for none. */
  tint: string | null;
  /** How strongly the tint colours the glass, 0 to 1. */
  tintStrength: number;
}

type SurfaceStyle = WebBlurStyle & {
  backgroundSize?: string;
  backgroundRepeat?: string;
};

/** One merged shape, as its layers are drawn. */
export interface GlassCluster {
  look: GlassLook;
  /** The id of the lens filter of the whole shape. */
  filterId: string;
  /** Where the backdrop layer is, in the px of the first piece's offset parent. */
  layer: ViewStyle;
  /** The outline of the shape as a CSS mask image. */
  mask: string;
  /** Where the image of the tints, the rim light and the shadow is, with the image. */
  surface: SurfaceStyle;
}

interface Piece extends GlassPieceInfo {
  token: object;
  /** What clips or isolates the piece under the container, or the container. */
  scope: DomElement | null;
}

interface Built extends GlassCluster {
  key: string;
  filter: LensFilterHandle;
}

/** A piece as it is on the page: its padding box in viewport px. */
interface Measured {
  piece: Piece;
  x: number;
  y: number;
  width: number;
  height: number;
  radii: [number, number, number, number];
}

const ids = new WeakMap<object, number>();
let lastId = 0;
/** A number that stands for an object in a signature. */
function idOf(value: object | null): number {
  if (!value) return 0;
  let id = ids.get(value);
  if (id === undefined) {
    id = ++lastId;
    ids.set(value, id);
  }
  return id;
}

/** How many image pixels one px gets: the device's ratio, as a whole number up to 3. */
function pixelRatio(): number {
  const ratio = dom.devicePixelRatio;
  if (!ratio || !Number.isFinite(ratio)) return 1;
  return Math.min(Math.max(Math.ceil(ratio - 0.01), 1), 3);
}

/**
 * How much the transforms above `element` scale it: its size on the page over
 * its laid out size. The laid out size is only known to the whole px, so a
 * difference that small counts as no scale at all.
 */
function scaleOf(
  element: DomElement,
  rect: { width: number; height: number }
): number {
  const wide = element.offsetWidth >= element.offsetHeight;
  const laidOut = wide ? element.offsetWidth : element.offsetHeight;
  const onPage = wide ? rect.width : rect.height;
  if (!(laidOut > 0) || Math.abs(onPage - laidOut) <= 0.51) return 1;
  const scale = onPage / laidOut;
  return scale > 0 && Number.isFinite(scale) ? scale : 1;
}

function isVisible(element: DomElement): boolean {
  if (typeof element.checkVisibility !== 'function') return true;
  return element.checkVisibility({
    // The names of Chrome 121 and later, then the first ones.
    opacityProperty: true,
    visibilityProperty: true,
    checkOpacity: true,
    checkVisibilityCSS: true,
  });
}

/**
 * Whether an element clips what is inside it or draws it as a group of its
 * own. Glass on either side of such an element cannot share one layer: the
 * layer would be cut off, or would lose the backdrop it reads.
 */
function isolates(style: Record<string, string>): boolean {
  const set = (value: string | undefined, off: string): boolean =>
    !!value && value !== off;
  return (
    set(style.overflowX, 'visible') ||
    set(style.overflowY, 'visible') ||
    set(style.opacity, '1') ||
    set(style.filter, 'none') ||
    set(style.backdropFilter, 'none') ||
    set(style.clipPath, 'none') ||
    set(style.maskImage, 'none') ||
    set(style.webkitMaskImage, 'none') ||
    set(style.mixBlendMode, 'normal') ||
    /paint|strict|content/.test(style.contain ?? '')
  );
}

function scopeOf(
  element: DomElement,
  container: DomElement
): DomElement | null {
  const computed = dom.getComputedStyle;
  let node = element.parentNode;
  while (node && node !== container) {
    if (computed && isolates(computed(node))) return node;
    node = node.parentNode;
  }
  // Null for a piece that is drawn outside the container, through a portal.
  return node;
}

const documentOrder = (a: Measured, b: Measured): number => {
  const position = a.piece.element.compareDocumentPosition?.(b.piece.element);
  if (position === undefined) return idOf(a.piece.token) - idOf(b.piece.token);
  // The bit worth 4 is set when b follows a.
  return Math.floor(position / 4) % 2 === 1 ? -1 : 1;
};

let scratch: DomCanvas | null = null;

/** A canvas of the given size to draw one image on, then read it back. */
function canvas(width: number, height: number) {
  const document = dom.document;
  if (!document) return null;
  scratch ??= document.createElement('canvas');
  scratch.width = width;
  scratch.height = height;
  const context = scratch.getContext('2d');
  return context ? { element: scratch, context } : null;
}

function imageUrl(image: UnionImage): string | null {
  const target = canvas(image.width, image.height);
  if (!target) return null;
  const pixels = target.context.createImageData(image.width, image.height);
  pixels.data.set(image.data);
  target.context.putImageData(pixels, 0, 0);
  return target.element.toDataURL('image/png');
}

const colours = new Map<string, UnionColor | null>();

/** Any CSS colour as numbers, or null when the browser does not know it. */
function cssColor(css: string): UnionColor | null {
  const known = colours.get(css);
  if (known !== undefined) return known;
  let colour = parseColor(css);
  if (!colour) {
    const target = canvas(1, 1);
    if (target) {
      const { context } = target;
      // An unknown colour leaves the fill style as it was.
      context.fillStyle = '#010203';
      context.fillStyle = css;
      if (context.fillStyle !== '#010203') {
        context.clearRect(0, 0, 1, 1);
        context.fillRect(0, 0, 1, 1);
        const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
        colour = [red ?? 0, green ?? 0, blue ?? 0, (alpha ?? 0) / 255];
      }
    }
  }
  if (colours.size > 256) colours.clear();
  colours.set(css, colour);
  return colour;
}

const shadowLists = new Map<string, UnionShadow[]>();

/** The inset or the outer shadows of a CSS `box-shadow` value, ready to draw. */
function shadowsOf(css: string, inset: boolean): UnionShadow[] {
  const key = `${inset ? 'i' : 'o'}${css}`;
  let list = shadowLists.get(key);
  if (!list) {
    list = [];
    for (const shadow of parseShadows(css)) {
      const color = shadow.inset === inset ? cssColor(shadow.color) : null;
      if (color) list.push({ ...shadow, color });
    }
    if (shadowLists.size > 32) shadowLists.clear();
    shadowLists.set(key, list);
  }
  return list;
}

/** Every value of a look that changes how a merged shape is drawn. */
const lookKey = (look: GlassLook): string =>
  `${look.optics.bezel}_${look.optics.depth}_${look.optics.lean}_${look.dispersion}_${look.rim}_${look.shadow}`;

const images = new Map<string, { mask: string; surface: string }>();

// Every group with pieces to watch takes its turn in one frame callback. It
// runs on each frame while something moves, and a few times a second when
// nothing does.
const groups = new Set<GlassGroup>();
let frame: number | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

function run(): void {
  frame = null;
  let busy = false;
  for (const group of [...groups]) {
    if (group.tick()) busy = true;
  }
  if (busy) watch();
  else rest();
}

function watch(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
  if (frame === null && groups.size > 0) frame = requestAnimationFrame(run);
}

function rest(): void {
  if (frame !== null || timer !== null || groups.size === 0) return;
  timer = setTimeout(() => {
    timer = null;
    if (frame === null && groups.size > 0) frame = requestAnimationFrame(run);
  }, IDLE_INTERVAL);
}

const EVENTS = ['transitionrun', 'animationstart'] as const;

/** The glass views of one LiquidGlassContainer and the shapes they merge into. */
export class GlassGroup {
  private readonly pieces = new Map<object, Piece>();
  private readonly listeners = new Set<() => void>();
  private clusters = new Map<object, Built>();
  private merged = new Set<object>();
  private retired: LensFilterHandle[] = [];
  private container: DomElement | null = null;
  private spacing = 0;
  private signature: Array<number | string> = [];
  private still = 0;
  private scopesStale = true;
  private queued = false;

  /** Calls `listener` whenever a shape is drawn anew, forms or falls apart. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Whether the piece is part of a merged shape, so it must not draw its own glass. */
  readonly isMerged = (token: object): boolean => this.merged.has(token);

  /** The merged shape whose layers the piece draws, for the first piece of each shape. */
  readonly clusterOf = (token: object): GlassCluster | null =>
    this.clusters.get(token) ?? null;

  /** Starts to follow the container on the page. Returns what stops it and drops every shape. */
  attach(container: DomElement): () => void {
    this.container = container;
    const wake = () => this.wake();
    const changed = () => {
      this.scopesStale = true;
      // A piece that left the page takes its layers with it at once.
      if (this.lostPiece()) this.refresh();
      this.wake();
    };
    const Mutation = dom.MutationObserver;
    const mutations = Mutation ? new Mutation(changed) : null;
    mutations?.observe(container, {
      attributes: true,
      attributeFilter: ['style', 'class'],
      childList: true,
      subtree: true,
    });
    const Resize = dom.ResizeObserver;
    const resizes = Resize ? new Resize(wake) : null;
    resizes?.observe(container);
    for (const type of EVENTS) container.addEventListener(type, wake);
    this.wake();
    return () => {
      mutations?.disconnect();
      resizes?.disconnect();
      for (const type of EVENTS) container.removeEventListener(type, wake);
      this.container = null;
      groups.delete(this);
      this.apply(new Map(), new Set());
      this.release();
    };
  }

  /** The container's `spacing`. */
  setSpacing(spacing: number): void {
    const next = Number.isFinite(spacing) ? Math.max(spacing, 0) : 0;
    if (next === this.spacing) return;
    this.spacing = next;
    this.queue();
  }

  /** Adds a piece, or describes it anew. Returns what removes it. */
  add(token: object, info: GlassPieceInfo): () => void {
    this.pieces.set(token, { ...info, token, scope: null });
    this.scopesStale = true;
    this.queue();
    return () => {
      this.pieces.delete(token);
      this.queue();
    };
  }

  /** Measures the pieces and draws what changed. One turn of the frame loop: true while it wants the next frame. */
  tick(): boolean {
    this.release();
    if (this.isIdle()) {
      groups.delete(this);
      return false;
    }
    if (this.refresh()) this.still = 0;
    else this.still += 1;
    return this.still < SETTLE_FRAMES;
  }

  /** Nothing to measure and nothing to clean up. */
  private isIdle(): boolean {
    return (
      this.pieces.size < 2 &&
      this.clusters.size === 0 &&
      this.retired.length === 0
    );
  }

  private wake(): void {
    this.still = 0;
    if (this.isIdle()) return;
    groups.add(this);
    watch();
  }

  /** Draws again once whatever is changing the pieces is done, before the next paint. */
  private queue(): void {
    if (this.queued) return;
    this.queued = true;
    Promise.resolve().then(() => {
      this.queued = false;
      this.refresh();
      this.wake();
    });
  }

  private lostPiece(): boolean {
    for (const token of this.merged) {
      if (this.pieces.get(token)?.element.isConnected === false) return true;
    }
    return false;
  }

  private release(): void {
    for (const filter of this.retired) filter.release();
    this.retired = [];
  }

  private apply(clusters: Map<object, Built>, merged: Set<object>): void {
    const kept = new Set(clusters.values());
    let changed = clusters.size !== this.clusters.size;
    for (const [token, built] of this.clusters) {
      if (clusters.get(token) !== built) changed = true;
      // The old filter stays in the page until the new layers are drawn.
      if (!kept.has(built)) this.retired.push(built.filter);
    }
    if (merged.size !== this.merged.size) changed = true;
    else
      for (const token of merged) if (!this.merged.has(token)) changed = true;
    this.clusters = clusters;
    this.merged = merged;
    if (changed) for (const listener of [...this.listeners]) listener();
  }

  /** Measures the pieces, and sorts and draws them again if anything moved. True if it did. */
  private refresh(): boolean {
    const container = this.container;
    if (!container || container.isConnected === false) return false;
    const base = container.getBoundingClientRect();
    const scale = scaleOf(container, base);
    const ratio = pixelRatio();
    const snap = (value: number): number => Math.round(value * ratio) / ratio;
    if (this.scopesStale) {
      for (const piece of this.pieces.values()) {
        piece.scope = scopeOf(piece.element, container);
      }
      this.scopesStale = false;
    }
    const signature: Array<number | string> = [this.spacing, ratio, scale];
    const measured: Measured[] = [];
    for (const piece of this.pieces.values()) {
      const element = piece.element;
      if (element.isConnected === false) continue;
      const rect = element.getBoundingClientRect();
      if (!(rect.width >= 1) || !(rect.height >= 1) || !isVisible(element)) {
        continue;
      }
      // The glass fills the padding box: the box on the page less the border.
      const own = scaleOf(element, rect);
      const item: Measured = {
        piece,
        x: rect.left + element.clientLeft * own,
        y: rect.top + element.clientTop * own,
        width: rect.width - (element.offsetWidth - element.clientWidth) * own,
        height:
          rect.height - (element.offsetHeight - element.clientHeight) * own,
        radii: piece.shape.radii.map((radius) => radius * own) as [
          number,
          number,
          number,
          number,
        ],
      };
      if (!(item.width >= 1) || !(item.height >= 1)) continue;
      measured.push(item);
      signature.push(
        idOf(piece.token),
        snap(item.x - base.left),
        snap(item.y - base.top),
        snap(item.width),
        snap(item.height),
        ...item.radii.map(snap),
        idOf(piece.scope),
        lookKey(piece.look),
        piece.tint ?? '',
        piece.tintStrength
      );
    }
    const same =
      signature.length === this.signature.length &&
      signature.every((value, index) => value === this.signature[index]);
    if (same) return false;
    this.signature = signature;

    const reach = this.spacing * MERGE_SMOOTHING * scale;
    const buckets = new Map<string, Measured[]>();
    for (const item of measured) {
      const key = `${idOf(item.piece.scope)}_${idOf(item.piece.look)}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(item);
      else buckets.set(key, [item]);
    }
    const clusters = new Map<object, Built>();
    const merged = new Set<object>();
    for (const bucket of buckets.values()) {
      if (bucket.length < 2) continue;
      const boxes = bucket.map((item): UnionPiece => ({
        ...item,
        optics: item.piece.look.optics,
      }));
      for (const indices of clusterPieces(boxes, reach)) {
        if (indices.length < 2) continue;
        const members = indices.map((index) => bucket[index]!);
        members.sort(documentOrder);
        const anchor = members[0]!.piece.token;
        const built = this.build(
          members,
          reach,
          ratio,
          this.clusters.get(anchor)
        );
        if (!built) continue;
        clusters.set(anchor, built);
        for (const member of members) merged.add(member.piece.token);
      }
    }
    this.apply(clusters, merged);
    return true;
  }

  /** The layers of one merged shape, or `previous` when it is still the same shape. */
  private build(
    members: Measured[],
    reach: number,
    ratio: number,
    previous: Built | undefined
  ): Built | null {
    // The layers are drawn next to the first piece, so they are placed in the
    // space of what that piece is positioned in.
    const anchor = members[0]!.piece.element;
    const origin = anchor.offsetParent ?? anchor.parentNode;
    if (!origin) return null;
    const frameOfOrigin = origin.getBoundingClientRect();
    const scale = scaleOf(origin, frameOfOrigin);
    const left = frameOfOrigin.left + origin.clientLeft * scale;
    const top = frameOfOrigin.top + origin.clientTop * scale;
    const snap = (value: number): number => Math.round(value * ratio) / ratio;
    const look = members[0]!.piece.look;
    const pieces = members.map((member): UnionPiece => {
      const colour = member.piece.tint ? cssColor(member.piece.tint) : null;
      const strength = colour ? colour[3] * member.piece.tintStrength : 0;
      return {
        x: snap((member.x - left) / scale + origin.scrollLeft),
        y: snap((member.y - top) / scale + origin.scrollTop),
        width: snap(member.width / scale),
        height: snap(member.height / scale),
        radii: member.radii.map((radius) => radius / scale) as [
          number,
          number,
          number,
          number,
        ],
        optics: look.optics,
        tint:
          colour && strength > 0
            ? [colour[0], colour[1], colour[2], strength]
            : null,
      };
    });
    const smoothing = reach / scale;
    const key = unionKey([
      ratio,
      smoothing,
      lookKey(look),
      ...pieces.flatMap((piece) => [
        piece.x,
        piece.y,
        piece.width,
        piece.height,
        ...piece.radii,
        ...(piece.tint ?? [-1]),
      ]),
    ]);
    if (previous?.key === key) return previous;

    const extent = unionExtent(pieces, smoothing);
    if (extent.width < 1 || extent.height < 1) return null;
    const rim = shadowsOf(look.rim, true);
    const shadow = shadowsOf(look.shadow, false);
    const margin = shadowReach(shadow);
    let cell = 1;
    while (
      cell < 4 &&
      ((extent.width + 2 * margin) * (extent.height + 2 * margin)) /
        (cell * cell) >
        FIELD_CELLS
    ) {
      cell += 1;
    }
    const layer = growBox(extent, 0, cell);
    const around = growBox(layer, margin, cell);
    let field: UnionField | null = null;
    // One more cell all round, so nothing read between two cells is cut short.
    const shape = (): UnionField =>
      (field ??= unionField(
        pieces,
        smoothing,
        growBox(around, cell, cell),
        cell
      ));

    const filter = acquireMapFilter(
      `u${key}`,
      () => unionMap(shape(), layer),
      lensScale(unionDepth(pieces)),
      look.dispersion
    );
    if (!filter) return null;
    let drawn = images.get(key);
    if (drawn) {
      // Keep the layouts used last.
      images.delete(key);
      images.set(key, drawn);
    } else {
      const sharp = Math.min(
        ratio,
        Math.max(1, Math.sqrt(IMAGE_PIXELS / (around.width * around.height)))
      );
      const mask = imageUrl(unionMask(shape(), layer, sharp));
      const surface = imageUrl(
        unionSurface(shape(), around, sharp, rim, shadow)
      );
      if (mask === null || surface === null) {
        filter.release();
        return null;
      }
      drawn = { mask, surface };
      images.set(key, drawn);
      if (images.size > IMAGE_CACHE_SIZE) {
        const oldest = images.keys().next().value;
        if (oldest !== undefined) images.delete(oldest);
      }
    }
    return {
      key,
      filter,
      look,
      filterId: filter.id,
      layer: {
        left: layer.x,
        top: layer.y,
        width: layer.width,
        height: layer.height,
      },
      mask: `url(${drawn.mask})`,
      surface: {
        left: around.x,
        top: around.y,
        width: around.width,
        height: around.height,
        backgroundImage: `url(${drawn.surface})`,
        backgroundSize: '100% 100%',
        backgroundRepeat: 'no-repeat',
      },
    };
  }
}

/** The group of the LiquidGlassContainer above, or null where glass does not merge. */
export const GlassGroupContext = createContext<GlassGroup | null>(null);

/**
 * The group a LiquidGlassContainer gives its glass views, once the container
 * is on the page. Null while `enabled` is false, during server-side rendering
 * and for the first client render.
 */
export function useGlassGroup(
  ref: RefObject<unknown>,
  enabled: boolean,
  spacing: number
): GlassGroup | null {
  const [group, setGroup] = useState<GlassGroup | null>(null);
  const spacingRef = useRef(spacing);
  spacingRef.current = spacing;
  useEffect(() => {
    const element = ref.current as DomElement | null;
    if (
      !enabled ||
      !element ||
      typeof element.addEventListener !== 'function'
    ) {
      setGroup(null);
      return undefined;
    }
    const next = new GlassGroup();
    next.setSpacing(spacingRef.current);
    const detach = next.attach(element);
    setGroup(next);
    return detach;
  }, [ref, enabled]);
  useEffect(() => {
    group?.setSpacing(spacing);
  }, [group, spacing]);
  return group;
}

const NO_RADII: ViewStyle = {};
const noGroup = () => () => {};
const notMerged = () => false;
const noCluster = () => null;

/** The layers of the merged shape a piece is the first of. Nothing for any other piece. */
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
  if (!cluster) return null;
  return (
    <>
      {/* No filter, opacity, mask or clip on this wrapper: the backdrop
          layer inside must read what is behind the container. */}
      <View style={[styles.layer, cluster.layer]}>
        <GlassBackdrop
          route={route}
          look={cluster.look}
          scheme={scheme}
          filterId={cluster.filterId}
          radii={NO_RADII}
          mask={cluster.mask}
        />
      </View>
      <View style={[styles.layer, cluster.surface]} />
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

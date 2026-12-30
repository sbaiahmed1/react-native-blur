/**
 * Merging on the web: the LiquidGlassView children of a LiquidGlassContainer
 * that come within reach of each other are drawn as one piece of glass, as
 * UIGlassContainerEffect does on iOS 26.
 *
 * The container holds a GlassGroup. Every LiquidGlassView under it joins the
 * group, which measures where the pieces are on the page and sorts them into
 * the shapes they form. While the container has a `spacing`, the group draws
 * the glass of every piece, alone or merged, so a piece looks the same just
 * before it joins a shape and just after it leaves one: no piece changes
 * hands between two ways of drawing while it moves. The pieces stop drawing
 * their own backdrop, tint, rim light and shadow, and the first piece of each
 * shape draws one set of layers for the whole shape, just under itself
 * (`glassGroupLayers.web.tsx`): the backdrop through one lens filter and an
 * outline mask, the shadow around it, and over it the tints and the rim
 * light. With no `spacing` nothing merges and every piece draws itself.
 */
import { dom, turnedOnPage, turnsBox } from './glassDom.web';
import type {
  DomCanvas,
  DomElement,
  DomIntersectionObserver,
  DomMutationObserver,
  DomMutationRecord,
  DomResizeObserver,
} from './glassDom.web';
import { acquireMapFilter, askForDataImages } from './glassFilter.web';
import type { LensFilterHandle } from './glassFilter.web';
import { lensScale } from './glassLens';
import type { LensShape } from './glassLens';
import { shadowFor } from './glassLook';
import type { GlassLook } from './glassLook';
import { MIRROR_ATTRIBUTE } from './glassMirrorTree.web';
import type { GlassRoute } from './glassSupport.web';
import { cssColor, sameTint } from './glassTint.web';
import { blurFor, frostReach, toneFor } from './glassTone';
import type { GlassTint } from './glassTint.web';
import { warnOnce } from './warnOnce';
import {
  CAST_MARGIN,
  MERGE_RADIUS,
  clusterPieces,
  growBox,
  parseShadows,
  shadowReach,
  shadowShift,
  unionDepth,
  unionExtent,
  unionField,
  unionKey,
  unionLight,
  unionMap,
  unionMask,
  unionCast,
  unionShade,
} from './glassUnion';
import type {
  UnionBox,
  UnionField,
  UnionImage,
  UnionPiece,
  UnionShadow,
} from './glassUnion';

/** Frames without a change after which a group stops measuring until something wakes it. */
const SETTLE_FRAMES = 30;
/** Above this many cells the merged shape is worked out on a coarser grid. */
const FIELD_CELLS = 160_000;
/** The shadow is soft, so it is worked out on cells of at least this many px. */
const SHADOW_CELL = 2;
/** The most pixels the mask or the rim light image of one shape may have. */
const IMAGE_PIXELS = 1_500_000;
/**
 * The same two limits for a shape that is changing, which is drawn on every
 * frame: a large one gets coarser cells and softer edges until it stops. At
 * rest a cell is at most 4 px and an image has at least one pixel per px;
 * while it changes, a shape of any size stays within these limits, down to
 * cells of 16 px and one image pixel for 4 px.
 */
const HURRIED_CELLS = 80_000;
const HURRIED_PIXELS = 128_000;
/**
 * How many times over those limits a shape may go to keep its floors (cells
 * of 4 px and one image pixel per px at rest). Past that it is drawn coarser:
 * at rest that is a shape of more than 6 million px, which no single screen
 * shows at one image pixel per px.
 */
const OVER_BUDGET = 4;
/** The most cells the coarse image of a shadow may have. */
const SHADOW_CELLS = 60_000;
/**
 * The longest drawing a changing shape may take, in ms, before the group
 * draws less often. One slow drawing is let pass. After `HURRIED_STRIKES` in
 * a row the group waits as long as the last one took before it draws again,
 * so drawing takes no more than half of the time. The glass of a very large
 * or very crowded group then follows its views a few frames late until they
 * rest.
 */
const HURRIED_TIME = 12;
const HURRIED_STRIKES = 3;
/** How far the blur of the glass thins out from the edge of its layer, in standard deviations. */
const BLUR_REACH = 2.5;
/** Frames without a change after which a shape drawn in a hurry is drawn again in full. */
const REFINE_FRAMES = 3;
/** How many finished shapes keep their images, so a layout seen before is not drawn again. */
const IMAGE_CACHE_SIZE = 12;

/** What a LiquidGlassView tells its container about itself. */
export interface GlassPieceInfo {
  element: DomElement;
  /** The size and corner radii of the piece as laid out. */
  shape: LensShape;
  look: GlassLook;
  /** The piece's tint, or null for none. */
  tint: GlassTint | null;
}

/** One merged shape, as its layers are drawn. Boxes are in the px of the first piece's offset parent. */
export interface GlassCluster {
  look: GlassLook;
  /**
   * The `opacity` of the pieces themselves. Their glass is drawn next to
   * them and not inside them, so it takes none of it by itself: a piece that
   * fades would keep solid glass. Pieces of different opacity do not merge.
   */
  opacity: number;
  /**
   * The lowest `z-index` of the pieces, or null where none has one. The
   * layers take it, so that they are stacked with their pieces and whatever
   * the pieces are raised over does not cover the glass.
   */
  zIndex: number | null;
  /** The blur of the shape, a Gaussian sigma in px: that of its thinnest piece. */
  blur: number;
  /**
   * True when the pieces are `position: fixed`. The layers are fixed as well
   * then, and the boxes are in the px of what fixed boxes are placed in, so
   * the glass stays with its pieces while the page scrolls under them.
   */
  fixed: boolean;
  /** The id of the lens filter of the whole shape, made for `backdrop`. */
  filterId: string;
  /**
   * The tint that filter draws: the one every piece has, or null. The
   * backdrop layer draws it flat where it cannot show the filtered backdrop.
   */
  tint: GlassTint | null;
  /**
   * Where the backdrop layer is: `layer` and enough room around it for the
   * blur of the glass, so the blur is whole everywhere inside the outline.
   */
  backdrop: UnionBox;
  /** The box the outline and the rim light are drawn in. */
  layer: UnionBox;
  /** The outline of the shape as a CSS mask image, the size of `layer`. */
  mask: string;
  /** The tints, the rim light and the shadow next to the glass, drawn over `lit`. */
  light: UnionImage;
  /** Where `light` goes: `layer`, and a margin where the two parts of the shadow fade into each other. */
  lit: UnionBox;
  /** Where the rest of the shadow is: `layer` and the room around it. */
  around: UnionBox;
  /** The coarse part of the shadow, stretched over `around` under `light`. */
  shadow: UnionImage;
}

interface Piece extends GlassPieceInfo {
  token: object;
  /** What clips or isolates the piece under the container, or the container. */
  scope: DomElement | null;
  /**
   * For a piece drawn through a portal, which has no scope: the part of the
   * page it is in (`portalOf`). Pieces of two portals do not share a layer,
   * which would be drawn in one of the two and stacked with it alone.
   */
  portal: DomElement | null;
  /** Whether something between the piece and the container turns it. */
  turnedAbove: boolean;
  /** Whether the piece is `position: fixed`: its layers are then fixed too. */
  fixed: boolean;
  /** Whether the piece is `position: sticky`: a scroll then moves it against its layers. */
  sticky: boolean;
  /** What a fixed piece is placed in when that is not the window. */
  fixedIn: DomElement | null;
}

interface Built extends GlassCluster {
  /** The shape and how finely it is drawn. */
  key: string;
  /** The shape alone, wherever it is. */
  shape: string;
  /** False for a shape drawn in a hurry, more coarsely than it is at rest. */
  final: boolean;
  filter: LensFilterHandle;
  /** Where the shape is: what its boxes are moved by, in px. */
  shiftX: number;
  shiftY: number;
  /** The boxes before they are moved there. */
  local: {
    backdrop: UnionBox;
    layer: UnionBox;
    lit: UnionBox;
    around: UnionBox;
  };
}

/**
 * A length to the 64th of a px: fine enough that glass placed by it is not
 * seen to be off, and coarse enough that two measurements of one layout agree.
 */
const fine = (value: number): number => Math.round(value * 64) / 64;

/** How many device pixels one px of the page is. */
function deviceRatio(): number {
  const ratio = dom.devicePixelRatio;
  return ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
}

/** The time in ms, for telling how long a drawing took. */
const now = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

/** What a shape without a shadow shows for one. */
const EMPTY_IMAGE: UnionImage = {
  width: 1,
  height: 1,
  data: new Uint8ClampedArray(4),
};

const moved = (box: UnionBox, x: number, y: number): UnionBox => ({
  ...box,
  x: box.x + x,
  y: box.y + y,
});

/** A piece as it is on the page: its padding box in viewport px. */
interface Measured {
  piece: Piece;
  x: number;
  y: number;
  width: number;
  height: number;
  radii: [number, number, number, number];
  /** The piece's own `opacity`. */
  opacity: number;
  /** The piece's own `z-index`, or null for `auto`. */
  zIndex: number | null;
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

const isElement = (node: DomElement): boolean =>
  node.nodeType === undefined || node.nodeType === 1;

/**
 * Whether a change is inside a copy of the page that a glass on the `mirror`
 * route keeps. Such a copy changes with every frame of what it follows.
 */
function inMirror(record: DomMutationRecord): boolean {
  let node = record.target ?? null;
  while (node) {
    if (
      isElement(node) &&
      typeof node.getAttribute === 'function' &&
      node.getAttribute(MIRROR_ATTRIBUTE) !== null
    ) {
      return true;
    }
    node = node.parentNode;
  }
  return false;
}

/** A piece's own `opacity`, from 0 to 1. */
function opacityOf(value: string | undefined): number {
  const opacity = Number.parseFloat(value ?? '');
  return Number.isFinite(opacity) ? Math.min(Math.max(opacity, 0), 1) : 1;
}

/** A piece's own `z-index`, or null for `auto`. */
function zIndexOf(value: string | undefined): number | null {
  const zIndex = Number.parseInt(value ?? '', 10);
  return Number.isFinite(zIndex) ? zIndex : null;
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
  // A piece drawn through a portal is not under the container: the way up
  // from it ends at the document, or at a shadow root, which have no style.
  while (node && node !== container && isElement(node)) {
    if (computed && isolates(computed(node))) return node;
    node = node.parentNode;
  }
  return node === container ? container : null;
}

/**
 * What the pieces of one portal have in common: the part of the page the
 * portal draws into, or for a piece put straight into the page with nothing
 * around it, what it was put into. Null for a piece that is not in the page.
 */
function portalOf(
  element: DomElement,
  container: DomElement
): DomElement | null {
  const root = portalRootOf(element, container);
  return root === element ? element.parentNode : root;
}

/** Whether fixed boxes inside an element are placed in it and not in the window. */
function holdsFixed(style: Record<string, string>): boolean {
  const set = (value: string | undefined): boolean =>
    !!value && value !== 'none';
  return (
    set(style.transform) ||
    set(style.perspective) ||
    set(style.filter) ||
    set(style.backdropFilter) ||
    /transform|perspective|filter/.test(style.willChange ?? '') ||
    /paint|layout|strict|content/.test(style.contain ?? '')
  );
}

/** What a `position: fixed` element is placed in, or null for the window. */
function fixedRootOf(element: DomElement): DomElement | null {
  const computed = dom.getComputedStyle;
  if (!computed) return null;
  let node = element.parentNode;
  while (node && isElement(node)) {
    if (holdsFixed(computed(node))) return node;
    node = node.parentNode;
  }
  return null;
}

/**
 * The highest element above `element` that the container is not under: what
 * to watch for a piece that is drawn outside the container, through a portal.
 */
function portalRootOf(
  element: DomElement,
  container: DomElement
): DomElement | null {
  let root: DomElement | null = null;
  let node: DomElement | null = element;
  while (node && isElement(node) && !node.contains(container)) {
    root = node;
    node = node.parentNode;
  }
  return root;
}

const documentOrder = (a: Measured, b: Measured): number => {
  const position = a.piece.element.compareDocumentPosition?.(b.piece.element);
  if (position === undefined) return idOf(a.piece.token) - idOf(b.piece.token);
  // The bit worth 4 is set when b follows a.
  return Math.floor(position / 4) % 2 === 1 ? -1 : 1;
};

/** Draws `image` on `target`, sized to it. */
export function paintImage(target: DomCanvas | null, image: UnionImage): void {
  if (!target) return;
  if (target.width !== image.width) target.width = image.width;
  if (target.height !== image.height) target.height = image.height;
  const context = target.getContext('2d');
  if (!context) return;
  let pixels: unknown;
  if (dom.ImageData) {
    pixels = new dom.ImageData(image.data, image.width, image.height);
  } else {
    const copy = context.createImageData(image.width, image.height);
    copy.data.set(image.data);
    pixels = copy;
  }
  context.putImageData(pixels, 0, 0);
}

let scratch: DomCanvas | null = null;

/** The canvas images are drawn on to read them back, never added to the page. */
function scratchCanvas(): DomCanvas | null {
  const document = dom.document;
  if (!document) return null;
  if (!scratch) {
    scratch = document.createElement('canvas');
    // Kept in memory and not on the GPU, which makes reading it back faster.
    scratch.getContext('2d', { willReadFrequently: true });
  }
  return scratch;
}

/**
 * How finely a shape of this size is drawn within a budget: the px one cell
 * of its field covers, and the image pixels per px of its mask and rim light.
 * `coarsest` and `bluntest` are as far as the two may go to stay within it.
 */
export function detail(
  extent: UnionBox,
  ratio: number,
  cells: number,
  pixels: number,
  coarsest: number,
  bluntest: number
): [cell: number, sharp: number] {
  const area = extent.width * extent.height;
  let cell = 1;
  while (cell < coarsest && area / (cell * cell) > cells) cell += 1;
  // The two floors are for how the glass looks, and hold for any shape a
  // screen is likely to show. A shape more than `OVER_BUDGET` times past the
  // budget at its floors is drawn coarser still: its fields and images are
  // memory, and no shape may take any amount of it.
  while (area / (cell * cell) > cells * OVER_BUDGET) cell += 1;
  const sharp = Math.min(ratio, Math.sqrt(pixels / area));
  const floor = Math.min(bluntest, Math.sqrt((pixels * OVER_BUDGET) / area));
  // In quarters, so the same shape gets the same images again, and so the
  // margin of the shadow is a whole number of image pixels.
  const quarters = (value: number) => Math.floor(value * 4) / 4;
  return [cell, Math.max(quarters(floor), quarters(sharp), 0.25)];
}

function imageUrl(image: UnionImage): string | null {
  const target = scratchCanvas();
  if (!target) return null;
  paintImage(target, image);
  const url = target.toDataURL('image/png');
  // A canvas too large for the browser gives `data:,`, which as a mask
  // would hide the glass: the views then draw their own.
  return url.startsWith('data:image/png') ? url : null;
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

const lookKeys = new WeakMap<GlassLook, string>();

/**
 * Every value of a look that changes how a merged shape is drawn. A look is
 * not changed once it is in use: a harness that tries another value puts
 * another object in its place.
 */
function lookKey(look: GlassLook): string {
  let key = lookKeys.get(look);
  if (key === undefined) {
    key = JSON.stringify([
      look.optics,
      look.frost,
      look.tone,
      look.thinTone,
      look.tint,
      look.dispersion,
      look.blur,
      look.rim,
      look.hairline,
      look.cast,
    ]);
    lookKeys.set(look, key);
  }
  return key;
}

/** A tint as numbers for a signature, or one number for none. */
const tintKey = (tint: GlassTint | null): number[] =>
  tint ? [...tint.rgb, tint.strength] : [-1];

const images = new Map<
  string,
  { mask: string; light: UnionImage; shadow: UnionImage }
>();

// The outline of a shape is a `data:` image used as a mask, and a page's
// Content-Security-Policy may refuse those (`img-src` without `data:`). The
// glass would then be masked away whole, so the group asks the page once, and
// where the answer is no it draws nothing: every view keeps its own glass.
// Until the page has answered, the group goes ahead as if it were yes.
let maskImages: boolean | null = null;
let asked = false;
const attached = new Set<GlassGroup>();

function askForMaskImages(): void {
  if (asked) return;
  if (!dom.document) return;
  asked = true;
  askForDataImages((allowed) => {
    maskImages = allowed;
    if (!allowed) for (const group of [...attached]) group.giveUp();
  });
}

// Every group that is awake takes its turn in one frame callback, on each
// frame while something moves. A group whose pieces have been still for a
// while goes to sleep and asks for no more frames: it is woken by what can
// move its pieces. Those are a write to the page under the container, a
// change of size of the container, of a piece or of what a piece is in, a
// CSS transition or animation, an image that loads, a resize of the window,
// and for a group with fixed or sticky pieces a scroll. What moves a piece
// without any of these, such as an animation started from script, sets off
// the watch a sleeping group keeps on where each piece is (`arm`). Nothing
// runs on a timer.
const groups = new Set<GlassGroup>();
let frame: number | null = null;

/** The frame time of the last turn of the loop. */
let turnedAt = -1;

/** The time of the frame being drawn, or null where the page cannot tell. */
function frameTime(): number | null {
  const time = dom.document?.timeline?.currentTime;
  return typeof time === 'number' ? time : null;
}

function run(): void {
  frame = null;
  turnedAt = frameTime() ?? -1;
  for (const group of [...groups]) {
    if (!group.tick()) groups.delete(group);
  }
  watch();
}

function watch(): void {
  if (frame === null && groups.size > 0) frame = requestAnimationFrame(run);
}

/**
 * Whether the loop still has its turn to come in the frame being drawn. A
 * change that is told of before it need not be measured twice.
 */
function turnAhead(): boolean {
  const time = frameTime();
  return frame !== null && time !== null && Math.abs(time - turnedAt) > 0.5;
}

/**
 * Puts the loop's next turn after every frame callback the page has asked
 * for so far. When pages move views from callbacks of their own, the loop
 * then comes after them and measures once, where each of them would have had
 * to be followed on its own.
 */
function turnLast(): void {
  if (frame === null || typeof dom.cancelAnimationFrame !== 'function') return;
  dom.cancelAnimationFrame(frame);
  frame = requestAnimationFrame(run);
}

/** The shares of a piece inside its own box at which its sentry reports. */
const SENTRY = [0, 0.25, 0.5, 0.75, 0.9, 0.98, 1];

/** What tells a group that its pieces may be moving, heard on its container. */
const EVENTS = [
  'transitionrun',
  'transitionstart',
  'transitionend',
  'transitioncancel',
  'animationstart',
  'animationiteration',
  'animationend',
  'animationcancel',
  'load',
] as const;

// A scroll moves pieces that are fixed or sticky against what scrolls, and a
// resize of the window can move anything. Both are heard once for all groups.
// A scroll event comes before the frame callbacks of its frame, so a group
// it wakes measures and draws in that same frame. Only a group with such
// pieces is woken by a scroll: the others cost a scrolling page nothing.
let listening = false;
const scrolledAll = (): void => {
  for (const group of [...attached]) group.nudge(true);
};
const resizedAll = (): void => {
  for (const group of [...attached]) group.nudge(false);
};

function listen(): void {
  if (listening || typeof dom.addEventListener !== 'function') return;
  listening = true;
  dom.addEventListener('scroll', scrolledAll, { capture: true, passive: true });
  dom.addEventListener('resize', resizedAll, { passive: true });
}

function unlisten(): void {
  if (!listening || attached.size > 0) return;
  listening = false;
  dom.removeEventListener?.('scroll', scrolledAll, { capture: true });
  dom.removeEventListener?.('resize', resizedAll);
}

/** The glass views of one LiquidGlassContainer and the shapes they merge into. */
export class GlassGroup {
  /**
   * How the page draws glass: on the `backdrop` route the merged layer needs
   * room around the shape for its blur, on the `mirror` route it does not.
   */
  constructor(private readonly route: GlassRoute = 'backdrop') {}

  private readonly pieces = new Map<object, Piece>();
  private readonly listeners = new Set<() => void>();
  private clusters = new Map<object, Built>();
  private merged = new Set<object>();
  private retired: LensFilterHandle[] = [];
  /** Those retired a turn earlier: the mirror route draws a shape a frame late and still reads its filter. */
  private outdated: LensFilterHandle[] = [];
  private container: DomElement | null = null;
  private spacing = 0;
  private signature: Array<number | string> = [];
  private still = 0;
  private scopesStale = true;
  private watchStale = true;
  private scrolled = false;
  private sentries: DomIntersectionObserver[] = [];
  private holdUntil = 0;
  private strikes = 0;
  /** Whether an observer has measured since the last turn of the frame loop, and whether it drew. */
  private looked: boolean | null = null;
  private queued = false;
  private mutations: DomMutationObserver | null = null;
  private resizes: DomResizeObserver | null = null;
  private watched: DomElement[] = [];
  /**
   * A transition or an animation started or stopped under the container. It
   * may turn a view, or what a view is in, and set it upright again: what
   * the group remembers of each view is read again.
   */
  private readonly heard = () => {
    this.scopesStale = true;
    this.wake();
  };

  /** Calls `listener` whenever a shape is drawn anew, forms or falls apart. */
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Whether the group draws the piece's glass, alone or in a merged shape, so the piece must not. */
  readonly isMerged = (token: object): boolean => this.merged.has(token);

  /** The shape whose layers the piece draws, for the first piece of each shape. */
  readonly clusterOf = (token: object): GlassCluster | null =>
    this.clusters.get(token) ?? null;

  /** Starts to follow the container on the page. Returns what stops it and drops every shape. */
  attach(container: DomElement): () => void {
    this.container = container;
    attached.add(this);
    // Whatever moves the pieces by writing styles is followed at once, in the
    // frame it writes them, and not a frame later when the loop next turns. A
    // piece that left the page takes its layers with it the same way.
    const Mutation = dom.MutationObserver;
    this.mutations = Mutation
      ? new Mutation((records) => {
          // What a mirror writes into its own copy moves no piece.
          if (records && records.length > 0 && records.every(inMirror)) {
            return;
          }
          this.scopesStale = true;
          // Only a change to what is in the page changes what is watched.
          if (
            !records ||
            records.some((record) => record.type !== 'attributes')
          ) {
            this.watchStale = true;
          }
          this.wake();
          // A mirror starts in a frame callback of its own. Layers that are
          // new must be in the page before that, or the mirror starts a
          // frame late: there every write is followed at once.
          const ordered = this.route === 'backdrop';
          // The loop's turn of this frame is still to come and will see it.
          if (ordered && groups.has(this) && turnAhead()) {
            this.looked = null;
            return;
          }
          this.look();
          // The page wrote after the loop's turn: next time the loop goes last.
          if (ordered) turnLast();
        })
      : null;
    // A change of size is known after layout, in time to draw in its frame.
    const Resize = dom.ResizeObserver;
    this.resizes = Resize
      ? new Resize(() => {
          // A new size can make a style rule start to match, as a container
          // query does, with no write to the page.
          this.scopesStale = true;
          this.look();
          this.wake();
        })
      : null;
    this.watchStale = true;
    this.wake();
    return () => {
      this.unwatch();
      this.mutations = null;
      this.resizes = null;
      this.container = null;
      attached.delete(this);
      unlisten();
      groups.delete(this);
      this.apply(new Map(), new Set());
      this.release();
      this.release();
    };
  }

  /**
   * Measures and draws now, for a change the page has just told of. The next
   * turn of the frame loop then has nothing left to measure.
   */
  private look(): void {
    const drawn = this.guarded(() => this.refresh(true)) === true;
    this.looked = this.looked === true || drawn;
    if (drawn) this.disarm();
  }

  private unwatch(): void {
    this.disarm();
    this.mutations?.disconnect();
    this.resizes?.disconnect();
    for (const element of this.watched) {
      for (const type of EVENTS) {
        element.removeEventListener(type, this.heard, { capture: true });
      }
    }
    this.watched = [];
  }

  /**
   * Watches everything that can move the pieces: the container and all under
   * it, and for a piece drawn elsewhere through a portal, the part of the
   * page it is in. Sizes are watched on the container, on every piece and on
   * what lies between the two.
   */
  private watch(): void {
    const container = this.container;
    if (!container) return;
    this.unwatch();
    const roots = new Set<DomElement>([container]);
    const sized = new Set<DomElement>([container]);
    for (const piece of this.pieces.values()) {
      const element = piece.element;
      if (element.isConnected === false) continue;
      const inside = container.contains(element);
      if (!inside) {
        const root = portalRootOf(element, container);
        if (root) {
          roots.add(root);
          // A portal that is moved or resized by what holds it writes
          // nothing under itself: its size tells.
          sized.add(root);
        }
      }
      let node: DomElement | null = element;
      while (node && isElement(node) && !roots.has(node)) {
        sized.add(node);
        node = node.parentNode;
      }
    }
    for (const root of roots) {
      this.mutations?.observe(root, {
        attributes: true,
        attributeFilter: ['style', 'class'],
        characterData: true,
        childList: true,
        subtree: true,
      });
      for (const type of EVENTS) {
        root.addEventListener(type, this.heard, {
          capture: true,
          passive: true,
        });
      }
      this.watched.push(root);
    }
    for (const element of sized) this.resizes?.observe(element);
  }

  /** Wakes the group for one frame: enough to see whether a scroll or a resize moved anything. */
  nudge(scroll: boolean): void {
    if (scroll && !this.scrolled) return;
    // A resize can make a style rule start to match, with no write to the
    // page: a view that a media query now fixes in the window, for one.
    if (!scroll) this.scopesStale = true;
    this.wake(1);
  }

  /**
   * Sets a watch on where every piece is against the container, for while the
   * group sleeps. Something can move a piece without a word: an animation
   * started from script, or a style rule that starts to match somewhere
   * above. An intersection observer whose root is cut to the piece's own box
   * tells when the piece leaves that box.
   */
  private arm(): void {
    const Sentry = dom.IntersectionObserver;
    const container = this.container;
    if (!Sentry || !container || this.sentries.length > 0) return;
    const base = container.getBoundingClientRect();
    for (const piece of this.pieces.values()) {
      const element = piece.element;
      // A fixed piece moves against the container with every scroll, and its
      // layers stay with it by themselves.
      if (piece.fixed || !container.contains(element)) continue;
      const rect = element.getBoundingClientRect();
      if (!(rect.width > 0) || !(rect.height > 0)) continue;
      const inset = [
        rect.top - base.top,
        base.left + base.width - rect.left - rect.width,
        base.top + base.height - rect.top - rect.height,
        rect.left - base.left,
      ].map((value) => `${-Math.floor(value)}px`);
      let first = true;
      const sentry = new Sentry(
        () => {
          // An observer reports once when it starts.
          if (first) first = false;
          else this.wake();
        },
        { root: container, rootMargin: inset.join(' '), threshold: SENTRY }
      );
      sentry.observe(element);
      this.sentries.push(sentry);
    }
  }

  private disarm(): void {
    for (const sentry of this.sentries) sentry.disconnect();
    this.sentries = [];
  }

  /** Hands the glass back to the views, for a page that cannot show the group's layers. */
  giveUp(): void {
    this.guarded(() => this.refresh());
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
    const known = this.pieces.get(token);
    this.pieces.set(token, {
      ...info,
      token,
      scope: null,
      portal: null,
      turnedAbove: false,
      fixed: false,
      sticky: false,
      fixedIn: null,
    });
    this.scopesStale = true;
    if (known?.element !== info.element) this.watchStale = true;
    this.queue();
    return () => {
      this.pieces.delete(token);
      this.watchStale = true;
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
    // What an observer measured since the last turn is not measured again.
    const looked = this.looked;
    this.looked = null;
    const drawn = this.guarded(() => {
      if (looked ?? this.refresh(true)) return true;
      if (this.still + 1 === REFINE_FRAMES && this.hasDrafts()) {
        // The pieces have stopped: draw what was hurried again in full.
        this.signature = [];
        this.refresh();
      }
      return false;
    });
    // A group that failed waits for the next change to its pieces.
    if (drawn === null) return false;
    if (drawn) this.disarm();
    this.still = drawn ? 0 : this.still + 1;
    if (this.still < SETTLE_FRAMES) return true;
    // An animation can hold its pieces still for a while and then go on,
    // with nothing to tell of it. While one runs the group stays awake.
    if (this.animated()) {
      this.still = 0;
      return true;
    }
    this.arm();
    return false;
  }

  /** Whether an animation or transition is running on a piece or on something a piece is in. */
  private animated(): boolean {
    for (const root of this.watched) {
      const running = root.getAnimations?.({ subtree: true });
      if (!running) continue;
      for (const animation of running) {
        if (animation.playState !== 'running') continue;
        const target = animation.effect?.target;
        if (!target) continue;
        for (const piece of this.pieces.values()) {
          if (target.contains(piece.element)) return true;
        }
      }
    }
    return false;
  }

  /**
   * Runs one turn of the group's work. If it throws, the views get their own
   * glass back and null is returned: a group that cannot draw must not take
   * the page's other glass, or the frame loop, down with it.
   */
  private guarded<T>(work: () => T): T | null {
    try {
      return work();
    } catch (error) {
      groups.delete(this);
      this.signature = [];
      try {
        this.apply(new Map(), new Set());
      } catch {
        // A listener that throws too has nothing more to lose.
      }
      warnOnce(
        'glass-group',
        `LiquidGlassContainer: the glass could not be merged (${String(error)}).`
      );
      return null;
    }
  }

  private hasDrafts(): boolean {
    for (const built of this.clusters.values()) if (!built.final) return true;
    return false;
  }

  /** Nothing to measure and nothing to clean up. */
  private isIdle(): boolean {
    return (
      (this.pieces.size === 0 || !this.draws()) &&
      this.clusters.size === 0 &&
      this.retired.length === 0 &&
      this.outdated.length === 0
    );
  }

  /** Whether the group draws glass at all: only with a spacing, on a page that shows its masks. */
  private draws(): boolean {
    return this.spacing > 0 && maskImages !== false;
  }

  /** Has the group measure on the coming frames: `frames` of them if nothing has moved. */
  private wake(frames = SETTLE_FRAMES): void {
    this.still = Math.min(this.still, SETTLE_FRAMES - frames);
    if (this.isIdle()) return;
    // Only a group that draws needs to know whether its mask can be shown.
    askForMaskImages();
    listen();
    groups.add(this);
    watch();
  }

  /** Draws again once whatever is changing the pieces is done, before the next paint. */
  private queue(): void {
    if (this.queued) return;
    this.queued = true;
    Promise.resolve().then(() => {
      this.queued = false;
      this.guarded(() => this.refresh());
      this.wake();
    });
  }

  private release(): void {
    for (const filter of this.outdated) filter.release();
    this.outdated = [];
    if (this.route === 'mirror') this.outdated = this.retired;
    else for (const filter of this.retired) filter.release();
    this.retired = [];
  }

  private apply(clusters: Map<object, Built>, merged: Set<object>): void {
    // A shape that only moved keeps its filter.
    const held = new Set<LensFilterHandle>();
    for (const built of clusters.values()) held.add(built.filter);
    let changed = clusters.size !== this.clusters.size;
    for (const [token, built] of this.clusters) {
      if (clusters.get(token) !== built) changed = true;
      // The old filter stays in the page until the new layers are drawn.
      if (!held.has(built.filter)) this.retired.push(built.filter);
    }
    if (merged.size !== this.merged.size) changed = true;
    else
      for (const token of merged) if (!this.merged.has(token)) changed = true;
    this.clusters = clusters;
    this.merged = merged;
    if (changed) for (const listener of [...this.listeners]) listener();
  }

  /**
   * Measures the pieces, and sorts and draws them again if anything moved.
   * True if it did. `hurried` is for a change that is likely one frame of
   * many, as when the pieces are being animated.
   */
  private refresh(hurried = false): boolean {
    const container = this.container;
    if (!container || container.isConnected === false) return false;
    // After a drawing that took too long, the next ones in a hurry wait. The
    // group stays awake meanwhile, and what moved is still there to see.
    if (hurried && now() < this.holdUntil) return true;
    const started = now();
    const changed = this.measure(container, hurried);
    if (changed && hurried) {
      const took = now() - started;
      this.strikes = took > HURRIED_TIME ? this.strikes + 1 : 0;
      this.holdUntil = this.strikes >= HURRIED_STRIKES ? now() + took : 0;
    }
    return changed;
  }

  private measure(container: DomElement, hurried: boolean): boolean {
    if (!this.draws()) {
      // Nothing merges, or nothing can be shown: every piece draws itself.
      if (this.clusters.size === 0 && this.merged.size === 0) return false;
      this.signature = [];
      this.apply(new Map(), new Set());
      return true;
    }
    const base = container.getBoundingClientRect();
    const scale = scaleOf(container, base);
    const ratio = pixelRatio();
    const device = deviceRatio();
    if (this.watchStale) {
      this.watchStale = false;
      this.watch();
    }
    if (this.scopesStale) {
      const computed = dom.getComputedStyle;
      let scrolled = false;
      for (const piece of this.pieces.values()) {
        piece.scope = scopeOf(piece.element, container);
        piece.portal =
          piece.scope === null ? portalOf(piece.element, container) : null;
        // Turned by something between it and the container: its box on the
        // page is then not its outline, and the group leaves it alone.
        piece.turnedAbove =
          !!piece.element.parentNode &&
          turnedOnPage(piece.element.parentNode, container);
        const position = computed ? computed(piece.element).position : '';
        piece.fixed = position === 'fixed';
        piece.sticky = position === 'sticky';
        piece.fixedIn = piece.fixed ? fixedRootOf(piece.element) : null;
        // A scroll moves these against what scrolls, or against each other.
        if (piece.fixed || piece.sticky || piece.scope === null) {
          scrolled = true;
        }
      }
      this.scrolled = scrolled;
      this.scopesStale = false;
    }
    const signature: Array<number | string> = [
      this.spacing,
      ratio,
      device,
      scale,
    ];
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
      const style = dom.getComputedStyle?.(element);
      // The group draws the glass of a view as its upright box on the page,
      // which is not the outline of a view that is turned. Such a view draws
      // its own glass.
      if (piece.turnedAbove || turnsBox(style?.transform)) continue;
      const item: Measured = {
        piece,
        opacity: opacityOf(style?.opacity),
        zIndex: zIndexOf(style?.zIndex),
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
        fine(item.x - base.left),
        fine(item.y - base.top),
        fine(item.width),
        fine(item.height),
        ...item.radii.map(fine),
        idOf(piece.scope ?? piece.portal),
        piece.fixed ? idOf(piece.fixedIn) + 1 : 0,
        lookKey(piece.look),
        ...tintKey(piece.tint),
        Math.round(item.opacity * 255),
        item.zIndex ?? 'auto'
      );
    }
    const same =
      signature.length === this.signature.length &&
      signature.every((value, index) => value === this.signature[index]);
    if (same) return false;
    this.signature = signature;

    // The radius of the fillets on the page. Pieces further apart than a
    // disc of it is wide do not touch each other's outline.
    const fillet = this.spacing * MERGE_RADIUS * scale;
    const buckets = new Map<string, Measured[]>();
    for (const item of measured) {
      // Fixed pieces and others do not share a layer: one of the two would
      // slide away from its glass when the page scrolls. Nor do pieces that
      // are not equally see-through: a layer has one opacity.
      const { scope, portal, fixed, fixedIn, look } = item.piece;
      const faded = Math.round(item.opacity * 255);
      const key = `${idOf(scope ?? portal)}_${fixed ? idOf(fixedIn) + 1 : 0}_${idOf(look)}_${faded}`;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(item);
      else buckets.set(key, [item]);
    }
    const clusters = new Map<object, Built>();
    const merged = new Set<object>();
    try {
      for (const bucket of buckets.values()) {
        const boxes = bucket.map((item): UnionPiece => ({
          ...item,
          optics: item.piece.look.optics,
        }));
        // A piece on its own is a shape too, drawn the same way as a merged one.
        for (const indices of clusterPieces(boxes, 2 * fillet)) {
          const members = indices.map((index) => bucket[index]!);
          members.sort(documentOrder);
          const anchor = members[0]!.piece.token;
          const built = this.build(
            members,
            fillet,
            ratio,
            device,
            this.clusters.get(anchor),
            hurried
          );
          if (!built) continue;
          clusters.set(anchor, built);
          for (const member of members) merged.add(member.piece.token);
        }
      }
    } catch (error) {
      // The shapes built so far in this pass are held by nothing yet. The
      // filters they took anew are released: those of a shape that was kept
      // as it was belong to the shape that is drawn.
      for (const [anchor, built] of clusters) {
        if (built.filter !== this.clusters.get(anchor)?.filter) {
          built.filter.release();
        }
      }
      throw error;
    }
    this.apply(clusters, merged);
    return true;
  }

  /** The layers of one merged shape, or `previous` when it is still the same shape. */
  private build(
    members: Measured[],
    fillet: number,
    ratio: number,
    device: number,
    previous: Built | undefined,
    hurried: boolean
  ): Built | null {
    // The layers are drawn next to the first piece, so they are placed in the
    // space of what that piece is positioned in.
    const first = members[0]!.piece;
    const anchor = first.element;
    // Fixed pieces get fixed layers, placed as they are: in the window, or in
    // what holds fixed boxes above them.
    const origin = first.fixed
      ? first.fixedIn
      : (anchor.offsetParent ?? anchor.parentNode);
    if (!origin && !first.fixed) return null;
    let scale = 1;
    let left = 0;
    let top = 0;
    let scrollLeft = 0;
    let scrollTop = 0;
    if (origin) {
      const frameOfOrigin = origin.getBoundingClientRect();
      scale = scaleOf(origin, frameOfOrigin);
      left = frameOfOrigin.left + origin.clientLeft * scale;
      top = frameOfOrigin.top + origin.clientTop * scale;
      scrollLeft = origin.scrollLeft;
      scrollTop = origin.scrollTop;
    }
    const look = first.look;
    // One tint on every piece is drawn by the lens filter, where it follows
    // what is under it, as it does on a piece alone. Pieces with different
    // tints get theirs as flat colours, mixed where the pieces join.
    const shared = first.tint;
    const uniform = members.every((member) =>
      sameTint(member.piece.tint, shared)
    );
    // A browser draws a box on whole device pixels of the space it is laid
    // out in, and so does every box of the layers. The pieces are put on those
    // pixels too: boxes that were each rounded on their own would come apart
    // by a pixel, which shows as a seam between the shadow and the glass.
    const onDevice = (value: number): number =>
      Math.round(value * device) / device;
    const placed = members.map((member): UnionPiece => {
      return {
        x: onDevice((member.x - left) / scale + scrollLeft),
        y: onDevice((member.y - top) / scale + scrollTop),
        width: fine(member.width / scale),
        height: fine(member.height / scale),
        radii: member.radii.map((radius) => radius / scale) as [
          number,
          number,
          number,
          number,
        ],
        optics: look.optics,
        tint: uniform ? null : (member.piece.tint?.flat ?? null),
      };
    });
    // The shape is worked out from its own corner, and its layers are put
    // where that corner is. So a shape that only moves keeps its images and
    // its filter: it is drawn once and then only put somewhere else.
    let shiftX = Infinity;
    let shiftY = Infinity;
    for (const piece of placed) {
      shiftX = Math.min(shiftX, piece.x);
      shiftY = Math.min(shiftY, piece.y);
    }
    const pieces = placed.map((piece): UnionPiece => ({
      ...piece,
      x: fine(piece.x - shiftX),
      y: fine(piece.y - shiftY),
    }));
    const radius = fillet / scale;
    const shapeKey = unionKey([
      ratio,
      radius,
      lookKey(look),
      ...(uniform ? tintKey(shared) : [-2]),
      ...pieces.flatMap((piece) => [
        piece.x,
        piece.y,
        piece.width,
        piece.height,
        ...piece.radii,
        ...(piece.tint ?? [-1]),
      ]),
    ]);
    // Every member has the opacity of the first: see where they are sorted.
    const opacity = members[0]!.opacity;
    const stacked = members.filter((member) => member.zIndex !== null);
    const zIndex =
      stacked.length > 0
        ? Math.min(...members.map((member) => member.zIndex ?? 0))
        : null;
    // A shape already drawn in full is not drawn again in a hurry.
    if (previous?.shape === shapeKey && (previous.final || hurried)) {
      if (
        previous.shiftX === shiftX &&
        previous.shiftY === shiftY &&
        previous.fixed === first.fixed &&
        previous.opacity === opacity &&
        previous.zIndex === zIndex
      ) {
        return previous;
      }
      return {
        ...previous,
        fixed: first.fixed,
        opacity,
        zIndex,
        shiftX,
        shiftY,
        backdrop: moved(previous.local.backdrop, shiftX, shiftY),
        layer: moved(previous.local.layer, shiftX, shiftY),
        lit: moved(previous.local.lit, shiftX, shiftY),
        around: moved(previous.local.around, shiftX, shiftY),
      };
    }

    const extent = unionExtent(pieces);
    if (extent.width < 1 || extent.height < 1) return null;
    // The shape is as thick as its thinnest piece.
    const side = Math.min(
      ...pieces.map((piece) => Math.min(piece.width, piece.height))
    );
    const rim = shadowsOf(look.rim, true);
    const shadow = shadowsOf(shadowFor(look, side), false);
    const full = detail(extent, ratio, FIELD_CELLS, IMAGE_PIXELS, 4, 1);
    const draft = detail(
      extent,
      ratio,
      HURRIED_CELLS,
      HURRIED_PIXELS,
      16,
      0.25
    );
    // Never finer in a hurry than at rest.
    const [cell, sharp] = hurried
      ? [Math.max(draft[0], full[0]), Math.min(draft[1], full[1])]
      : full;
    const key = `${shapeKey}_${cell}_${sharp}`;
    const layer = growBox(extent, 0, cell);
    // Chromium blurs what the lens filter hands it with nothing around it, so
    // the blur thins out toward the edge of the layer. The layer is wider than
    // the shape by what that takes, and by what the frost needs to take in
    // what lies around the glass. The mirror keeps its own blur whole to the
    // edge, and every px of it is a px to copy and filter: there the layer is
    // wider only by what the frost needs.
    const blur = blurFor(look.blur, side);
    const room =
      this.route === 'backdrop'
        ? Math.max(Math.ceil(BLUR_REACH * blur), frostReach(look.frost))
        : frostReach(look.frost);
    const backdrop = growBox(layer, room, cell);
    // The shadow is soft: one coarse image around the box of the glass, and
    // next to the glass a fine part drawn with the rim light.
    // Its cells are whole cells of the field, and few enough for any size.
    const reach = shadowReach(shadow);
    const shaded = (extent.width + 2 * reach) * (extent.height + 2 * reach);
    const far =
      cell *
      Math.ceil(Math.max(SHADOW_CELL, Math.sqrt(shaded / SHADOW_CELLS)) / cell);
    const margin = shadow.length > 0 ? CAST_MARGIN * far : 0;
    const lit = growBox(layer, margin, cell);
    const around = growBox(layer, Math.max(reach, margin), far);
    // The lens, the outline and the rim light need every cell of the shape,
    // and a little past it for a light that is moved off the edge.
    let near: UnionField | null = null;
    const shape = (): UnionField =>
      (near ??= unionField(
        pieces,
        radius,
        growBox(layer, Math.ceil(shadowShift(rim)) + 2, cell),
        cell
      ));

    const filter = acquireMapFilter(
      `u${shapeKey}_${cell}`,
      () => unionMap(shape(), backdrop),
      lensScale(unionDepth(pieces)),
      look.dispersion,
      {
        frost: look.frost,
        tone: toneFor(look.tone, look.thinTone, side),
        tint: uniform && shared ? shared.affine : null,
      }
    );
    if (!filter) return null;
    let drawn = images.get(key);
    if (drawn) {
      // Keep the layouts used last.
      images.delete(key);
      images.set(key, drawn);
    } else {
      try {
        const mask = imageUrl(unionMask(shape(), layer, sharp));
        if (mask === null) {
          filter.release();
          return null;
        }
        const cast =
          margin > 0
            ? unionCast(unionShade(pieces, shadow, far), around, far, layer)
            : undefined;
        drawn = {
          mask: `url(${mask})`,
          light: unionLight(shape(), layer, sharp, rim, cast),
          shadow: cast ? cast.image : EMPTY_IMAGE,
        };
      } catch (error) {
        // The filter is held by no shape yet: nothing else would release it.
        filter.release();
        throw error;
      }
      images.set(key, drawn);
      if (images.size > IMAGE_CACHE_SIZE) {
        const oldest = images.keys().next().value;
        if (oldest !== undefined) images.delete(oldest);
      }
    }
    return {
      key,
      shape: shapeKey,
      final: cell === full[0] && sharp === full[1],
      filter,
      look,
      opacity,
      zIndex,
      blur,
      fixed: first.fixed,
      filterId: filter.id,
      tint: uniform && shared ? shared : null,
      shiftX,
      shiftY,
      local: { backdrop, layer, lit, around },
      backdrop: moved(backdrop, shiftX, shiftY),
      layer: moved(layer, shiftX, shiftY),
      lit: moved(lit, shiftX, shiftY),
      around: moved(around, shiftX, shiftY),
      ...drawn,
    };
  }
}

/**
 * The glass mirror: a live copy of what is painted behind a piece of glass,
 * kept inside the glass. Safari and Firefox cannot run an SVG filter on the
 * backdrop of an element, but they run one on the element's own content, so
 * there the lens bends this copy.
 *
 * A mirror holds one box per ancestor of the glass, nested like the
 * ancestors, each with that ancestor's background, border and clipping. In
 * each box sit copies of the ancestor's children that paint before the glass
 * and reach it, held at the place and size measured from the page. Inside a
 * copy, children far from the glass are empty boxes of the right size. The
 * copies follow the page through a MutationObserver, scroll events and one
 * measuring pass per frame while something moves.
 */
import { dom } from './glassDom.web';
import {
  releaseMirrorFilters,
  retainMirrorFilters,
} from './glassMirrorFilter.web';
import { ELEMENT_NODE, page } from './glassMirrorDom.web';
import type {
  ComputedStyle,
  MirrorAnimation,
  MirrorCanvas,
  MirrorDocument,
  MirrorElement,
  MirrorEvent,
  MirrorMutation,
  MirrorMutationObserver,
  MirrorNode,
  MirrorRect,
  MirrorSizeObserver,
} from './glassMirrorDom.web';
import {
  MIRROR_ATTRIBUTE,
  MirrorTooLarge,
  SCROLL_ATTRIBUTE,
  alphaOf,
  arrange,
  backdropChain,
  backdropSources,
  boxOf,
  cloneKind,
  cloneTree,
  fitPicture,
  flatTransform,
  flatten,
  flattening,
  grown,
  holdSize,
  layoutSize,
  matrixValues,
  overlaps,
  reconcile,
  recount,
  syncAttribute,
  syncControl,
  wholeSize,
} from './glassMirrorTree.web';
import type {
  Box,
  BoxSize,
  ChainLink,
  CloneJob,
  MirrorWrite,
} from './glassMirrorTree.web';

/** How many times in a row a mirror that gave up looks again by itself. */
const RETRIES_ALONE = 6;

/** What a mirror is doing. Only `live` shows the copy. `paused` waits for a scroll to end. */
export type MirrorState = 'pending' | 'live' | 'paused' | 'failed';

/** Limits and distances of a mirror, in CSS px. A test can change them. */
export const MIRROR_LIMITS = {
  /** Children of a copy that reach within this distance of the glass are copied with their content. */
  zone: 360,
  /** Content further than this from the glass becomes an empty box again. */
  far: 720,
  /** Another glass's mirror is copied when that glass is within this distance. */
  near: 0,
  /** The glass looks for its backdrop again after it moved this far. */
  step: 16,
  /** The most copies one mirror may hold. Past it the glass draws without a mirror. */
  copies: 3000,
  /** The largest glass that gets a mirror, as an area, without the room its layer takes around it. */
  area: 260000,
  /** How many pixels a mirror keeps per px of its blur radius (see `mirrorShrink`). */
  samples: 2,
  /** The fewest pixels per CSS px a mirror is drawn with. */
  density: 0.5,
  /** The most pixels per CSS px a mirror of frosted glass is drawn with. */
  frostDensity: 1,
  /**
   * How much a mirror drawn smaller is taken to soften by itself, in its own
   * pixels (see `mirrorBlur`). 0 asks for the blur as it is: Safari rounds a
   * small blur to whole pixels of the smaller mirror, so a finer correction
   * only jumps from one step to the next.
   */
  softening: 0,
  /** Draw the mirror smaller in Firefox too. 0 for no: see `mirrorShrink`. */
  shrinkGecko: 0,
  /**
   * How long after the last scroll event a copy comes back, in ms. WebKit
   * scrolls on another thread, so a copy shown during a scroll trails it.
   */
  rest: 120,
  /** A box that scrolls further than this from the glass does not show in it. */
  around: 96,
  /** How long the measuring pass keeps running after the last change, in ms. */
  burst: 320,
  /** How long a mirror that failed waits before it tries again, in ms. */
  retry: 1500,
};

/** An element that an animation is changing, and the properties it changes. */
interface Moving {
  target: MirrorElement;
  /** camelCase names, as a computed style has them. */
  names: string[];
}

/** What a copy holds for the animations of its original. */
interface Sample {
  source: MirrorElement;
  names: Set<string>;
}

const KEYFRAME_KEYS = new Set([
  'offset',
  'computedOffset',
  'easing',
  'composite',
]);
const animatedNames = new WeakMap<object, string[]>();

/** The elements that animations are changing right now, and whether any is still running. */
function movingElements(): { moving: Moving[]; running: boolean } {
  const moving: Moving[] = [];
  let running = false;
  let animations: MirrorAnimation[] = [];
  try {
    animations = page.document?.getAnimations?.() ?? [];
  } catch {
    // An engine without the Web Animations API has nothing to sample.
  }
  for (const animation of animations) {
    const effect = animation.effect;
    const target = effect?.target;
    if (!effect || !target || effect.pseudoElement) continue;
    let names = animatedNames.get(animation);
    if (!names) {
      const found = new Set<string>();
      for (const keyframe of effect.getKeyframes?.() ?? []) {
        for (const key of Object.keys(keyframe)) {
          if (!KEYFRAME_KEYS.has(key)) found.add(key);
        }
      }
      names = Array.from(found);
      animatedNames.set(animation, names);
    }
    if (!names.length) continue;
    moving.push({ target, names });
    if (animation.playState === 'running') running = true;
  }
  return { moving, running };
}

/** A camelCase property name as CSS writes it. */
const cssName = (name: string): string =>
  name === 'cssFloat'
    ? 'float'
    : name === 'cssOffset'
      ? 'offset'
      : name.startsWith('--')
        ? name
        : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

interface Pin {
  x: number;
  y: number;
  width: number;
  height: number;
  /** How much larger a layer draws than the box it sits in. 1 when left out. */
  scale?: number;
}

/**
 * How much larger than its layout an element is drawn, from every `scale`
 * above it and its own: the width of its rect over the width the layout gave
 * it. 1 where that cannot be told.
 */
function scaleOf(element: MirrorElement, width: number): number {
  const laid = element.offsetWidth;
  if (typeof laid !== 'number' || !(laid > 0) || !(width > 0)) return 1;
  const scale = width / laid;
  return Math.abs(scale - 1) < 0.0005 ? 1 : scale;
}

/** A copy of a child of an ancestor, held where its original is. */
interface Root {
  source: MirrorElement;
  node: MirrorElement;
  pin: Pin | null;
}

/** The box that stands for one ancestor of the glass. */
interface Layer {
  source: MirrorElement;
  child: MirrorElement;
  node: MirrorElement;
  roots: Root[];
  pin: Pin | null;
  decor: string;
  /** Whether the ancestor's background is solid, which is where the chain of ancestors stops. */
  solid: boolean | null;
}

const styleOf = (element: MirrorElement): ComputedStyle =>
  page.getComputedStyle!(element);

const samePin = (a: Pin | null, b: Pin): boolean =>
  !!a &&
  Math.abs(a.x - b.x) < 0.02 &&
  Math.abs(a.y - b.y) < 0.02 &&
  Math.abs(a.width - b.width) < 0.02 &&
  Math.abs(a.height - b.height) < 0.02 &&
  Math.abs((a.scale ?? 1) - (b.scale ?? 1)) < 0.0002;

const px = (value: number): string => `${Number(value.toFixed(3))}px`;

const numbers = (text: string): number[] =>
  (text.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);

/**
 * The top left corner of an element's box before its transform, in viewport
 * px. The middle of a transformed box is the middle of its bounding box, so
 * the corner follows from the size the layout gave it.
 */
function layoutCorner(
  rect: MirrorRect,
  size: BoxSize,
  style: ComputedStyle
): [left: number, top: number] {
  const transform = style.transform ?? 'none';
  const translate = style.translate ?? 'none';
  const scale = style.scale ?? 'none';
  const rotate = style.rotate ?? 'none';
  if (
    transform === 'none' &&
    translate === 'none' &&
    scale === 'none' &&
    rotate === 'none'
  ) {
    return [rect.left, rect.top];
  }
  let [a, b, c, d, e, f] = [1, 0, 0, 1, 0, 0];
  const values = matrixValues(transform);
  if (values.length === 16) {
    [a, b, c, d, e, f] = [
      values[0]!,
      values[1]!,
      values[4]!,
      values[5]!,
      values[12]!,
      values[13]!,
    ];
  } else if (values.length === 6) {
    [a, b, c, d, e, f] = values as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
  }
  if (translate !== 'none') {
    const parts = translate.split(/\s+/);
    const part = (text: string | undefined, side: number): number => {
      const value = Number.parseFloat(text ?? '0') || 0;
      return text?.endsWith('%') ? (value / 100) * side : value;
    };
    e += part(parts[0], size.width);
    f += part(parts[1], size.height);
  }
  const origin = numbers(style.transformOrigin ?? '');
  const ox = origin.length >= 2 ? origin[0]! : size.width / 2;
  const oy = origin.length >= 2 ? origin[1]! : size.height / 2;
  const dx = size.width / 2 - ox;
  const dy = size.height / 2 - oy;
  const middleX = rect.left + rect.width / 2;
  const middleY = rect.top + rect.height / 2;
  return [
    middleX - ox - (a * dx + c * dy) - e,
    middleY - oy - (b * dx + d * dy) - f,
  ];
}

/** Holds a copy at a place and size in its layer, whatever its own classes say. */
function placeRoot(node: MirrorElement, pin: Pin): void {
  const style = node.style;
  holdSize(node, pin);
  style.setProperty('position', 'absolute', 'important');
  style.setProperty('inset', 'auto', 'important');
  style.setProperty('left', px(pin.x), 'important');
  style.setProperty('top', px(pin.y), 'important');
  style.setProperty('margin', '0', 'important');
}

function placeLayer(node: MirrorElement, pin: Pin): void {
  const style = node.style;
  const scale = pin.scale ?? 1;
  const grow = scale === 1 ? '' : ` scale(${Number(scale.toFixed(5))})`;
  style.setProperty(
    'transform',
    `translate(${px(pin.x)}, ${px(pin.y)})${grow}`
  );
  style.setProperty('width', px(pin.width));
  style.setProperty('height', px(pin.height));
}

// What a layer takes from its ancestor: the paint of the ancestor's own box,
// and the text properties its children inherit.
//
// Not its opacity, nor anything else that is laid over the ancestor as a
// whole (a filter, a blend mode, a mask). The mirror is inside the glass, so
// inside every ancestor it has a layer for, and the page applies those to the
// whole copy already. A layer that took the opacity as well would show that
// ancestor's paint through the glass fainter than it is next to the glass.
const DECOR: ReadonlyArray<readonly [css: string, computed: string]> = [
  ['background-color', 'backgroundColor'],
  ['background-image', 'backgroundImage'],
  ['background-size', 'backgroundSize'],
  ['background-position', 'backgroundPosition'],
  ['background-repeat', 'backgroundRepeat'],
  ['background-origin', 'backgroundOrigin'],
  ['background-clip', 'backgroundClip'],
  ['border-top-width', 'borderTopWidth'],
  ['border-right-width', 'borderRightWidth'],
  ['border-bottom-width', 'borderBottomWidth'],
  ['border-left-width', 'borderLeftWidth'],
  ['border-top-style', 'borderTopStyle'],
  ['border-right-style', 'borderRightStyle'],
  ['border-bottom-style', 'borderBottomStyle'],
  ['border-left-style', 'borderLeftStyle'],
  ['border-top-color', 'borderTopColor'],
  ['border-right-color', 'borderRightColor'],
  ['border-bottom-color', 'borderBottomColor'],
  ['border-left-color', 'borderLeftColor'],
  ['border-top-left-radius', 'borderTopLeftRadius'],
  ['border-top-right-radius', 'borderTopRightRadius'],
  ['border-bottom-right-radius', 'borderBottomRightRadius'],
  ['border-bottom-left-radius', 'borderBottomLeftRadius'],
  ['clip-path', 'clipPath'],
  ['color', 'color'],
  ['font-family', 'fontFamily'],
  ['font-size', 'fontSize'],
  ['font-weight', 'fontWeight'],
  ['font-style', 'fontStyle'],
  ['line-height', 'lineHeight'],
  ['letter-spacing', 'letterSpacing'],
  ['text-align', 'textAlign'],
  ['text-transform', 'textTransform'],
  ['white-space', 'whiteSpace'],
  ['direction', 'direction'],
];

function readDecor(source: MirrorElement): Array<[string, string]> {
  const style = styleOf(source);
  const decor: Array<[string, string]> = [];
  for (const [css, computed] of DECOR) {
    const value = style[computed];
    if (value) decor.push([css, value]);
  }
  const clips =
    (style.overflowX ?? 'visible') !== 'visible' ||
    (style.overflowY ?? 'visible') !== 'visible';
  decor.push(['overflow', clips ? 'hidden' : 'visible']);
  return decor;
}

const STAGE_STYLE =
  'position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;contain:layout style;pointer-events:none;user-select:none;-webkit-user-select:none';

const LAYER_STYLE =
  'position:absolute;left:0;top:0;margin:0;padding:0;box-sizing:border-box;transform-origin:0 0';

/** Whether this is Firefox's engine. Every other engine on this route is treated as WebKit. */
const isGecko = (): boolean => !!dom.CSS?.supports?.('-moz-appearance', 'none');

// What every copy obeys, whatever its own classes say.
const SHEET_RULES = [
  // A copy of a box that scrolls is scrolled by the mirror, never by itself.
  // A copy never animates by itself either: it would start over when it is
  // made, out of step with its original. The mirror samples the original.
  `[${MIRROR_ATTRIBUTE}] * { scroll-behavior: auto !important; scroll-snap-type: none !important; animation: none !important; transition: none !important; }`,
];

// WebKit draws some boxes in a layer of their own, and an SVG filter on an
// ancestor does not reach those: they would show through the glass unbent.
// These rules, and `flatten`, keep every copy out of such a layer.
const FLAT_RULES = [
  // A hidden overflow still scrolls from script.
  `[${MIRROR_ATTRIBUTE}] [${SCROLL_ATTRIBUTE}] { overflow: hidden !important; }`,
  `[${MIRROR_ATTRIBUTE}] [${SCROLL_ATTRIBUTE}="gutter"] { scrollbar-gutter: stable !important; }`,
  `[${MIRROR_ATTRIBUTE}] * { will-change: auto !important; -webkit-backface-visibility: visible !important; backface-visibility: visible !important; perspective: none !important; transform-style: flat !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }`,
];

interface Sheet {
  replaceSync(text: string): void;
}
type SheetHost = {
  adoptedStyleSheets?: Sheet[];
  head?: MirrorElement | null;
};

let sheet: Sheet | null = null;
let sheetElement: MirrorElement | null = null;

/** Puts the mirror's own style rules in the page while a mirror needs them. */
function addSheet(): void {
  const document = page.document as (MirrorDocument & SheetHost) | undefined;
  if (!document || sheet || sheetElement) return;
  const rules = isGecko() ? SHEET_RULES : [...SHEET_RULES, ...FLAT_RULES];
  const text = rules.join('\n');
  const Constructed = (globalThis as { CSSStyleSheet?: new () => Sheet })
    .CSSStyleSheet;
  try {
    if (Constructed && Array.isArray(document.adoptedStyleSheets)) {
      const made = new Constructed();
      made.replaceSync(text);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, made];
      sheet = made;
      return;
    }
  } catch {
    // Older engines cannot construct a style sheet: use an element.
  }
  const element = document.createElement('style');
  element.setAttribute('data-rnblur-mirror-style', '');
  (element as unknown as { textContent: string }).textContent = text;
  (document.head ?? document.body)?.appendChild(element);
  sheetElement = element;
}

function removeSheet(): void {
  const document = page.document as (MirrorDocument & SheetHost) | undefined;
  if (sheet && document && Array.isArray(document.adoptedStyleSheets)) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (other) => other !== sheet
    );
  }
  sheet = null;
  sheetElement?.parentNode?.removeChild(sheetElement);
  sheetElement = null;
}

class Mirror {
  private stage: MirrorElement | null = null;
  private backing: MirrorElement | null = null;
  private backingColor = '';
  private layers: Layer[] = [];
  private layerOf = new Map<MirrorElement, Layer>();
  private rootOf = new Map<MirrorElement, Root>();
  private job: CloneJob;
  private pictures: Array<[MirrorCanvas, MirrorCanvas]> = [];
  private observer: MirrorMutationObserver | null = null;
  private sizes: MirrorSizeObserver | null = null;
  private sight: MirrorSizeObserver | null = null;
  private state: MirrorState = 'pending';
  private inSight = true;
  /** The layers and their copies must be found again. */
  private stale = true;
  /** The copies must be pruned again around where the glass is now. */
  private rescan = false;
  private dirtyParents = new Set<MirrorElement>();
  private dirtyWholes = new Set<MirrorElement>();
  private dirtyDecor = new Set<Layer>();
  private scanBox: Box | null = null;
  private drift = 0;
  private retryAt = 0;
  /** The timer that wakes a failed mirror when its wait is over. */
  private retryTimer: unknown = null;
  private size: BoxSize = { width: 0, height: 0 };
  private lastGlass: Box | null = null;
  /** The last error a pass ran into, kept for the report. */
  fault: string | null = null;
  private shrink = 1;
  private room = 0;
  private failures = 0;
  /** A style or class changed since the page last went quiet, and when the copies were last pruned for it. */
  private restyled = false;
  private restyledAt = 0;
  /** The originals that scrolled while the mirror was paused. */
  private scrolls = new Set<MirrorElement>();
  /** The attributes to copy in the next pass. */
  private attributes = new Map<MirrorElement, Set<string>>();
  /** The timer that ends a pause. */
  private pauseTimer: unknown = null;
  /** The copies that hold sampled values of an animation, with the properties sampled. */
  private sampled = new Map<MirrorElement, Sample>();
  /** Whether the copies were all counted in this pass. */
  private counted = false;
  private watchedTargets: MirrorElement[] = [];
  private isFlowRoot = false;
  /** Whether a copy changed outside a pass, which the stage has not been painted anew for. */
  private changed = false;
  /** Whether the glass and all that shows behind it sit in one solid box, and move with it. */
  private rigid = false;
  /** Where each scroller was at its last scroll event. */
  private places = new WeakMap<object, [top: number, left: number]>();

  constructor(
    readonly anchor: MirrorElement,
    readonly host: MirrorElement,
    private readonly onState: (state: MirrorState) => void
  ) {
    this.job = {
      styleOf,
      zone: { left: 0, top: 0, right: 0, bottom: 0 },
      far: { left: 0, top: 0, right: 0, bottom: 0 },
      near: { left: 0, top: 0, right: 0, bottom: 0 },
      copies: new WeakMap(),
      stubs: new WeakMap(),
      budget: { left: MIRROR_LIMITS.copies },
      fresh: new WeakSet(),
      scrolled: [],
      pictures: [],
      flat: !isGecko(),
      createElement: (name) => page.document!.createElement(name),
    };
    const Sight = page.IntersectionObserver;
    if (typeof Sight === 'function') {
      this.sight = new Sight(
        (entries) => {
          const last = entries[entries.length - 1];
          if (!last || last.isIntersecting === this.inSight) return;
          this.inSight = last.isIntersecting;
          if (!this.inSight) this.clear('pending');
          else {
            this.stale = true;
            this.waitForScroll();
          }
          wake();
        },
        { rootMargin: '96px' }
      );
      this.sight.observe(anchor);
    }
  }

  /**
   * Draws the copy `shrink` times smaller than the page. The host is then
   * that much smaller than the glass, and something above it scales it back.
   */
  setShrink(shrink: number): void {
    this.shrink = shrink > 0 ? shrink : 1;
    if (this.stage) this.fit(this.stage);
  }

  setRoom(room: number): void {
    this.room = room > 0 ? room : 0;
  }

  /**
   * Switches the stage between two display types that lay it out the same.
   * Where only its copies change, WebKit leaves parts of a filtered stage as
   * they were painted before.
   */
  private renewBoxes(): void {
    this.isFlowRoot = !this.isFlowRoot;
    const display = this.isFlowRoot ? 'flow-root' : 'block';
    this.stage?.style.setProperty('display', display);
  }

  private fit(stage: MirrorElement): void {
    if (this.shrink === 1) stage.style.removeProperty('transform');
    else stage.style.setProperty('transform', `scale(${1 / this.shrink})`);
  }

  destroy(): void {
    this.sight?.disconnect();
    this.sight = null;
    this.clear('pending', false);
  }

  /** Drops every copy and stops watching the page. */
  private clear(state: MirrorState, report = true): void {
    this.observer?.disconnect();
    this.observer = null;
    this.sizes?.disconnect();
    this.sizes = null;
    this.watchedTargets = [];
    this.sweep();
    this.stage = null;
    this.backing = null;
    this.backingColor = '';
    this.layers = [];
    this.layerOf.clear();
    this.rootOf.clear();
    this.pictures = [];
    this.job.copies = new WeakMap();
    this.job.stubs = new WeakMap();
    this.dirtyParents.clear();
    this.dirtyWholes.clear();
    this.dirtyDecor.clear();
    this.attributes.clear();
    this.scrolls.clear();
    this.endPause();
    this.scanBox = null;
    this.drift = 0;
    this.stale = true;
    this.disarm();
    this.setState(state, report);
  }

  /**
   * Takes every stage out of the host. A rebuild that fails before its new
   * stage is in the page leaves the old one there, which `this.stage` no
   * longer names.
   */
  private sweep(): void {
    let node = this.host.firstChild;
    while (node) {
      const next = node.nextSibling;
      if (
        node.nodeType === ELEMENT_NODE &&
        (node as MirrorElement).getAttribute(MIRROR_ATTRIBUTE) !== null
      ) {
        this.host.removeChild(node);
      }
      node = next;
    }
  }

  private setState(state: MirrorState, report = true): void {
    if (state === this.state) return;
    this.state = state;
    // A mirror that shows its copy again has nothing left to wait for.
    if (state === 'live') this.disarm();
    if (report) this.onState(state);
  }

  private fail(now: number): void {
    this.clear('failed');
    this.retryAt = now + this.arm();
  }

  /**
   * Sets the timer that wakes a failed mirror, and returns how long it waits
   * in ms. A mirror that gave up watches nothing, so what made the backdrop
   * too large can go away without a word: a list that was still loading, a
   * sheet that was still opening. Each failure in a row doubles the wait, up
   * to a minute. A backdrop that stays too large is not tried for ever: once
   * the longest wait has passed, only the page wakes the mirror, by a scroll,
   * a touch or a change of size.
   */
  private arm(): number {
    this.disarm();
    this.failures += 1;
    const wait = Math.min(
      MIRROR_LIMITS.retry * 2 ** Math.min(this.failures - 1, 5),
      60000
    );
    if (this.failures > RETRIES_ALONE) return wait;
    this.retryTimer = page.setTimeout(() => {
      this.retryTimer = null;
      if (this.state !== 'failed') return;
      // The timer and the clock of a pass need not agree to the ms.
      this.retryAt = 0;
      wake();
    }, wait);
    return wait;
  }

  private disarm(): void {
    if (this.retryTimer === null) return;
    page.clearTimeout(this.retryTimer as never);
    this.retryTimer = null;
  }

  report(): MirrorReport {
    return {
      state: this.state,
      layers: this.layers.length,
      roots: this.layers.reduce((sum, layer) => sum + layer.roots.length, 0),
      budget: this.job.budget.left,
      fault: this.fault,
    };
  }

  /** Shows the page itself until it has stopped scrolling. */
  private pause(): void {
    this.endPause();
    this.pauseTimer = page.setTimeout(() => {
      this.pauseTimer = null;
      this.stale = true;
      this.rescan = true;
      wake();
    }, MIRROR_LIMITS.rest);
    this.setState('paused');
  }

  private endPause(): void {
    if (this.pauseTimer === null) return;
    page.clearTimeout(this.pauseTimer as never);
    this.pauseTimer = null;
  }

  /** Leaves the first copy of a glass that comes into a scrolling page for later. */
  waitForScroll(): void {
    if (!this.job.flat) return;
    const now = clock();
    for (const [target, until] of scrolling) {
      if (now < until && this.minds(target)) return this.pause();
    }
  }

  /** Whether a scroll of `target` moves the glass against what is behind it. */
  private minds(target: MirrorNode): boolean {
    const top = this.layers[this.layers.length - 1]?.source;
    const rigid = this.rigid && !this.job.pinned;
    if (target.nodeType !== ELEMENT_NODE) return !rigid;
    const source = target as MirrorElement;
    if (source.contains(this.anchor)) {
      return !(rigid && top && source !== top && source.contains(top));
    }
    // Its content shows only behind a glass that has a copy of it.
    if (this.stage && !this.job.copies.has(source)) return false;
    const glass = boxOf(this.anchor.getBoundingClientRect());
    return overlaps(
      boxOf(source.getBoundingClientRect()),
      grown(glass, MIRROR_LIMITS.around)
    );
  }

  /** Whether anything is still due after the page went quiet. */
  unsettled(): boolean {
    if (this.pauseTimer !== null) return false;
    if (!this.inSight || !this.stage || !this.scanBox) return false;
    if (this.restyled) {
      this.restyled = false;
      this.stale = true;
      this.rescan = true;
      return true;
    }
    const moved =
      !!this.lastGlass &&
      (Math.abs(this.lastGlass.left - this.scanBox.left) >= 1 ||
        Math.abs(this.lastGlass.top - this.scanBox.top) >= 1);
    if (this.drift < 1 && !moved) return false;
    this.stale = true;
    this.rescan = true;
    return true;
  }

  /** A scroll event from anywhere in the page. */
  /** Whether a scroll of `target` has to pause this mirror. It reads layout and changes nothing. */
  heeds(target: MirrorNode): boolean {
    if (!this.job.flat || (!this.stage && this.pauseTimer === null)) {
      return false;
    }
    return this.state !== 'failed' && this.minds(target);
  }

  scrolled(target: MirrorNode, heeded: boolean): boolean {
    // A mirror that gave up tries again once the page moves.
    if (this.state === 'failed') return true;
    if (this.job.flat) {
      if (this.job.copies.has(target)) {
        this.scrolls.add(target as MirrorElement);
      }
      if (heeded) this.pause();
      return false;
    }
    if (!this.stage) return false;
    if (target.nodeType !== ELEMENT_NODE) return true;
    const source = target as MirrorElement;
    const copy = this.job.copies.get(source) as MirrorElement | undefined;
    // The glass itself moved with what scrolled.
    const carried = source.contains(this.anchor);
    if (!copy) return carried;
    const [top, left] = this.places.get(source) ?? [
      copy.scrollTop,
      copy.scrollLeft,
    ];
    this.places.set(source, [source.scrollTop, source.scrollLeft]);
    this.drift += Math.abs(source.scrollTop - top);
    this.drift += Math.abs(source.scrollLeft - left);
    copy.scrollTop = source.scrollTop;
    copy.scrollLeft = source.scrollLeft;
    if (this.drift < MIRROR_LIMITS.zone / 2) return carried;
    this.rescan = true;
    return true;
  }

  /** Scrolls the copies to where their originals came to rest. */
  private settle(writes: MirrorWrite[]): void {
    for (const source of this.scrolls) {
      const copy = this.job.copies.get(source) as MirrorElement | undefined;
      if (!copy) continue;
      const { scrollTop, scrollLeft } = source;
      writes.push(() => {
        copy.scrollTop = scrollTop;
        copy.scrollLeft = scrollLeft;
      });
    }
    this.scrolls.clear();
  }

  /** A form control changed under the user's hands. */
  typed(target: MirrorNode): boolean {
    const copy = this.job.copies.get(target);
    if (!copy || target.nodeType !== ELEMENT_NODE) return false;
    syncControl(target as MirrorElement, copy as MirrorElement);
    this.changed = true;
    return true;
  }

  /** The layout of the page may have changed without a mutation. */
  touch(structure: boolean): void {
    if (structure) this.stale = true;
    this.rescan = true;
  }

  /**
   * A style or a class changed on something the mirror shows or could show.
   * The copies are found and pruned again: at once for the first change, at
   * most four times a second while changes keep coming, and once more when
   * the page goes quiet.
   */
  private restyle(): void {
    const now = clock();
    if (!this.restyled || now - this.restyledAt > 250) {
      this.restyledAt = now;
      this.stale = true;
      this.rescan = true;
    }
    this.restyled = true;
  }

  private onMutations = (records: MirrorMutation[]): void => {
    const { copies, stubs } = this.job;
    for (const record of records) {
      const target = record.target;
      // The mirror's own copies sit under the ancestors it watches.
      if (this.host.contains(target)) continue;
      if (record.type === 'characterData') {
        const copy = copies.get(target);
        if (copy) {
          copy.data = target.data;
          this.changed = true;
        } else this.touchWhole(target);
        continue;
      }
      const element = target as MirrorElement;
      const layer = this.layerOf.get(element);
      if (record.type === 'attributes') {
        if (layer) {
          this.dirtyDecor.add(layer);
          // A new class or style on an ancestor may lay its children out
          // anew, and bring behind the glass one that was nowhere near it.
          // Not the innermost one, which is the glass's own box: the glass
          // writes its press and its place there many times a second, and
          // nothing in that box is drawn before the mirror.
          if (layer !== this.layers[0]) this.restyle();
          continue;
        }
        const copy = copies.get(element) as MirrorElement | undefined;
        // A copy has no id, but its layout may come from one.
        const name =
          record.attributeName === 'id' ? 'style' : record.attributeName;
        const restyled = name === 'style' || name === 'class';
        if (!copy) {
          // A sibling of the way to the glass that was hidden, or elsewhere,
          // may be behind the glass now.
          const parent = element.parentNode;
          if (restyled && parent && this.layerOf.has(parent)) {
            this.restyle();
          } else this.touchWhole(element);
        } else if (name) {
          const names = this.attributes.get(element);
          if (names) names.add(name);
          else this.attributes.set(element, new Set([name]));
          // A new style or class may show, hide, move or resize the original.
          // What a mirror writes to its own layer does none of that.
          if (restyled && !ownLayers.has(element)) this.restyle();
        }
        continue;
      }
      const removed = record.removedNodes;
      for (let index = 0; index < removed.length; index++) {
        const node = removed[index];
        if (node) copies.delete(node);
      }
      if (layer) {
        this.stale = true;
        continue;
      }
      const copy = copies.get(element);
      if (!copy) this.touchWhole(element);
      else if (!stubs.has(copy)) {
        const kind = cloneKind(element);
        if (kind === 'element') this.dirtyParents.add(element);
        // What is copied whole is copied again for a child of its own, a
        // path added to an SVG or an option to a select, as it is for a
        // change deeper inside it (`touchWhole`).
        else if (kind === 'whole') this.dirtyWholes.add(element);
      }
    }
    // Only WebKit is slow to read a style after each write. Elsewhere the copy keeps up within the frame.
    if (!this.job.flat) for (const write of this.syncAttributes(false)) write();
    wake();
  };

  /** Something changed inside an element that is copied whole: copy it again. */
  private touchWhole(node: MirrorNode): void {
    let up: MirrorNode | null = node;
    for (let depth = 0; up && depth < 48; depth++) {
      if (this.job.copies.has(up)) {
        const element = up as MirrorElement;
        if (up.nodeType === ELEMENT_NODE && cloneKind(element) === 'whole') {
          this.dirtyWholes.add(element);
        }
        return;
      }
      up = up.parentNode;
    }
  }

  /** Watches the originals of every copy, and the ancestors of the glass. */
  private watch(): void {
    const Observer = page.MutationObserver;
    if (typeof Observer !== 'function') return;
    const targets: MirrorElement[] = [];
    for (const layer of this.layers) {
      targets.push(layer.source);
      for (const root of layer.roots) targets.push(root.source);
    }
    if (this.observer && this.sameTargets(targets)) return;
    this.watchedTargets = targets;
    if (this.observer) {
      const pending = this.observer.takeRecords();
      this.observer.disconnect();
      if (pending.length) this.onMutations(pending);
    } else {
      this.observer = new Observer(this.onMutations);
    }
    this.sizes?.disconnect();
    const Sizes = page.ResizeObserver;
    // A ResizeObserver reports every element once when it starts watching.
    let armed = false;
    this.sizes =
      typeof Sizes === 'function'
        ? new Sizes(() => {
            if (!armed) {
              armed = true;
              return;
            }
            this.rescan = true;
            wake();
          })
        : null;
    this.sizes?.observe(this.anchor);
    const top = this.layers[this.layers.length - 1];
    for (const layer of this.layers) {
      this.observer.observe(layer.source, {
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'id'],
        // Under the outermost ancestor every class and style is watched: a
        // child of an ancestor that was hidden is no copy yet, and a change
        // of its style is the only news that it now shows behind the glass.
        subtree: layer === top,
      });
      this.sizes?.observe(layer.source);
      for (const root of layer.roots) {
        this.observer.observe(root.source, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
        });
        this.sizes?.observe(root.source);
      }
    }
  }

  private sameTargets(targets: MirrorElement[]): boolean {
    const before = this.watchedTargets;
    return (
      before.length === targets.length &&
      before.every((target, index) => target === targets[index])
    );
  }

  /**
   * Reads the page and returns the changes the copies need, or null when
   * there are none. Nothing is written here, so a frame measures every mirror
   * before it changes any of them.
   */
  measure(now: number, moving: Moving[] = []): MirrorWrite[] | null {
    if (!this.inSight || this.pauseTimer !== null) return null;
    if (this.state === 'failed' && now < this.retryAt) return null;
    const rect = this.anchor.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      return this.stage ? [() => this.clear('pending')] : null;
    }
    // The limit is on the glass. The room a frosted layer takes around it is
    // not counted, or regular glass would be too large far sooner than clear.
    const ownWidth = Math.max(rect.width - 2 * this.room, 1);
    const ownHeight = Math.max(rect.height - 2 * this.room, 1);
    if (ownWidth * ownHeight > MIRROR_LIMITS.area) {
      if (this.state !== 'failed') return [() => this.fail(now)];
      // Still too large. Any pass may ask again, which costs one rect, and
      // the timer asks when nothing else does.
      if (this.retryTimer === null) this.arm();
      return null;
    }
    // A stage is put in the page by the writes of the pass that builds it.
    // Where those were dropped, the stage is built again: nothing else would
    // put it there, and the host would keep showing the stage before it.
    if (this.stage && this.stage.parentNode !== this.host) this.stage = null;
    const glass = boxOf(rect);
    this.lastGlass = glass;
    const job = this.job;
    job.zone = grown(glass, MIRROR_LIMITS.zone);
    job.far = grown(glass, MIRROR_LIMITS.far);
    job.near = grown(glass, MIRROR_LIMITS.near);
    job.scrolled = [];
    job.pictures = [];
    job.fresh = new WeakSet();
    const writes: MirrorWrite[] = [];
    try {
      const moved = this.scanBox
        ? Math.max(
            Math.abs(glass.left - this.scanBox.left),
            Math.abs(glass.top - this.scanBox.top),
            Math.abs(glass.right - this.scanBox.right),
            Math.abs(glass.bottom - this.scanBox.bottom)
          )
        : Infinity;
      if (moved > MIRROR_LIMITS.step) this.stale = true;
      if (moved > MIRROR_LIMITS.zone / 2) this.rescan = true;
      // A stage built in this pass is pruned as it is copied.
      const rescan = this.rescan && !!this.stage;
      this.counted = rescan || !this.stage;
      if (rescan) job.budget.left = MIRROR_LIMITS.copies;
      if (this.stale || !this.stage) {
        this.discover(glass, writes);
        this.scanBox = glass;
        this.drift = 0;
      }
      for (const source of this.dirtyParents) {
        const copy = job.copies.get(source) as MirrorElement | undefined;
        if (copy && !job.stubs.has(copy)) {
          reconcile(source, copy, job, writes, false);
        }
      }
      for (const source of this.dirtyWholes) {
        this.recopy(source, writes, !rescan);
      }
      if (rescan) {
        for (const layer of this.layers) {
          for (const root of layer.roots) {
            // One made in this pass was counted and pruned as it was made.
            if (job.fresh.has(root.node)) continue;
            // A root is a copy like any other: a full pass counts it too,
            // or a mirror could keep any number of them.
            recount(root.source, root.node, job);
            const { source, node } = root;
            const flat = flattening(source, job);
            if (flat) writes.push(() => flat(node));
            if (cloneKind(root.source) !== 'element') continue;
            reconcile(root.source, root.node, job, writes, true);
          }
        }
        this.scanBox = glass;
        this.drift = 0;
      }
      this.dirtyParents.clear();
      this.dirtyWholes.clear();
      // First, as the other changes are made on top of a copied style.
      writes.unshift(...this.syncAttributes());
      this.stale = false;
      this.rescan = false;
      this.sample(moving, writes);
      this.settle(writes);
      this.decorate(glass, writes);
      this.pin(glass, writes);
    } catch (error) {
      if (!(error instanceof MirrorTooLarge)) throw error;
      if (this.counted) return [() => this.fail(now)];
      // The budget only counts down between full passes, so this may be a
      // count that ran ahead and no more. Count again before giving up. The
      // pass is dropped with its changes, though, and it has already taken
      // note of them: of a new root in its layer, of a copy made again.
      // Nothing later would put those in the page. So the next pass starts
      // over with a new stage, which counts every copy, and gives up for
      // good reason if that is too many. The stage in the page stays there
      // until the new one takes its place.
      this.stage = null;
      this.stale = true;
      wake();
      return null;
    }
    const scrolls = job.scrolled.map(
      ([source, copy]) => [copy, source.scrollTop, source.scrollLeft] as const
    );
    if (job.pictures.length) this.pictures.push(...job.pictures);
    const changed = this.changed || writes.length > 0 || scrolls.length > 0;
    this.changed = false;
    if (this.job.flat && changed) {
      writes.push(() => this.renewBoxes());
    }
    if (!writes.length && !scrolls.length && !this.pictures.length) {
      if (this.state !== 'live') return [() => this.setState('live')];
      return null;
    }
    writes.push(() => {
      for (const [copy, top, left] of scrolls) {
        copy.scrollTop = top;
        copy.scrollLeft = left;
      }
      this.draw();
      this.watch();
      this.failures = 0;
      this.setState('live');
    });
    return writes;
  }

  /**
   * Draws every canvas and video the mirror shows onto its copy. It runs with
   * the changes of a pass, once the copies are where they belong, because
   * only then can a copy be told from one that was pruned away: a copy made
   * in this pass has no parent until then, and one inside a part of the page
   * that was pruned away keeps its parent for good. A copy that is not in
   * the stage is let go, or it would be drawn on every frame for nothing.
   */
  private draw(): void {
    const stage = this.stage;
    this.pictures = this.pictures.filter(
      ([source, copy]) =>
        source.isConnected !== false && !!stage && stage.contains(copy)
    );
    for (const [source, copy] of this.pictures) {
      try {
        fitPicture(source, copy);
        const context = copy.getContext('2d');
        context?.clearRect(0, 0, copy.width, copy.height);
        context?.drawImage(source, 0, 0, copy.width, copy.height);
      } catch {
        // A canvas that cannot be read stays an empty box.
      }
    }
  }

  /**
   * Gives each copy the values its original's animations have right now. A
   * copy never animates by itself, so this is how it moves with its original.
   * Returns whether any original with a copy is animating.
   */
  private sample(moving: Moving[], writes: MirrorWrite[]): void {
    const { copies, flat } = this.job;
    const next = new Map<MirrorElement, Sample>();
    for (const { target, names } of moving) {
      const layer = this.layerOf.get(target);
      if (layer) this.dirtyDecor.add(layer);
      const copy = copies.get(target) as MirrorElement | undefined;
      if (!copy || copy.nodeType !== ELEMENT_NODE) continue;
      const style = styleOf(target);
      let sample = next.get(copy);
      if (!sample) {
        sample = { source: target, names: new Set() };
        next.set(copy, sample);
      }
      for (const name of names) {
        sample.names.add(name);
        const raw = style[name];
        const value =
          name === 'transform' && flat ? (flatTransform(raw) ?? 'none') : raw;
        if (value === undefined) continue;
        writes.push(() =>
          copy.style.setProperty(cssName(name), value, 'important')
        );
      }
    }
    // An animation that ended leaves its copy to its classes again.
    for (const [copy, sample] of this.sampled) {
      const kept = next.get(copy)?.names;
      const dropped = Array.from(sample.names).filter(
        (name) => !kept?.has(name)
      );
      if (!dropped.length) continue;
      const source = sample.source;
      writes.push(() => {
        for (const name of dropped) copy.style.removeProperty(cssName(name));
        this.hold(source, copy);
      });
    }
    this.sampled = next;
  }

  /**
   * Whether the mirror shows something that changes with no word to the page:
   * a canvas, which script may draw on at any time, or a video that plays.
   */
  painting(): boolean {
    if (!this.inSight || !this.stage || this.pauseTimer !== null) return false;
    return this.pictures.some(
      ([source]) =>
        source.tagName.toUpperCase() !== 'VIDEO' ||
        (source as { paused?: boolean }).paused === false
    );
  }

  /** Whether any copy is following an animation. */
  following(): boolean {
    return this.pauseTimer === null && this.sampled.size > 0;
  }

  /**
   * Copies the attributes that changed. Every original is read before any
   * copy is written, as one read after each write has the browser compute
   * the styles of the page again each time.
   */
  private syncAttributes(inPass = true): MirrorWrite[] {
    const writes: MirrorWrite[] = [];
    const { copies, fresh, stubs } = this.job;
    for (const [source, names] of this.attributes) {
      const copy = copies.get(source) as MirrorElement | undefined;
      // A copy made in the pass that is running has the attributes of now.
      if (!copy || (inPass && fresh.has(copy))) continue;
      const restyled = names.has('style') || names.has('class');
      const flat = restyled ? flattening(source, this.job) : null;
      writes.push(() => {
        for (const name of names) syncAttribute(source, copy, name);
        if (!restyled) return;
        // The copied style replaced what the mirror keeps in it.
        flat?.(copy);
        const size = stubs.get(copy);
        if (size) holdSize(copy, size);
        const root = this.rootOf.get(source);
        if (root?.pin && root.node === copy) placeRoot(copy, root.pin);
      });
    }
    this.attributes.clear();
    return writes;
  }

  /** Puts back what the mirror keeps in the inline style of a copy. */
  private hold(source: MirrorElement, copy: MirrorElement): void {
    flatten(source, copy, this.job);
    const size = this.job.stubs.get(copy);
    if (size) holdSize(copy, size);
    const root = this.rootOf.get(source);
    if (root?.pin && root.node === copy) placeRoot(copy, root.pin);
  }

  /**
   * Copies an element that is copied whole again. `refund` gives back what
   * the copy it replaces was counted for, so that a chart that redraws
   * itself ten times does not count as ten charts. Not in a full pass, which
   * starts its count at nothing and has not counted the old copy.
   */
  private recopy(
    source: MirrorElement,
    writes: MirrorWrite[],
    refund: boolean
  ): void {
    const old = this.job.copies.get(source);
    const parent = old?.parentNode;
    if (!old || !parent) return;
    // A copy that is not in the stage any more, or whose root this pass has
    // just let go, is not made again. Nothing would put the new copy in the
    // page, and it would count against the budget all the same.
    if (!this.holds(old)) return;
    if (refund && old.nodeType === ELEMENT_NODE) {
      this.job.budget.left += wholeSize(old as MirrorElement);
    }
    const fresh = cloneTree(source, this.job);
    if (!fresh) return;
    const root = this.rootOf.get(source);
    if (root) {
      root.node = fresh;
      root.pin = null;
    }
    writes.push(() => {
      if (old.parentNode !== parent) return;
      parent.insertBefore(fresh, old);
      parent.removeChild(old);
    });
  }

  /**
   * Whether a copy is in the stage, under a root the mirror still keeps. A
   * copy in a part that was pruned away keeps its parent, and a root that a
   * pass lets go stays in the page until the writes of that pass run.
   */
  private holds(copy: MirrorNode): boolean {
    const stage = this.stage;
    if (!stage || !stage.contains(copy)) return false;
    const layers = new Set<MirrorNode>(this.layers.map((layer) => layer.node));
    // The root above the copy: what is put straight into a layer.
    let root: MirrorNode = copy;
    while (root.parentNode && !layers.has(root.parentNode)) {
      root = root.parentNode;
    }
    if (!root.parentNode) return false;
    for (const kept of this.rootOf.values()) {
      if (kept.node === root) return true;
    }
    return false;
  }

  /** Finds the ancestors of the glass and the children of each that paint behind it. */
  private discover(glass: Box, writes: MirrorWrite[]): void {
    const document = page.document!;
    const chain = backdropChain(this.anchor, styleOf, glass);
    const same =
      !!this.stage &&
      chain.length === this.layers.length &&
      chain.every(
        (link, index) =>
          this.layers[index]!.source === link.ancestor &&
          this.layers[index]!.child === link.child
      );
    if (!same) this.rebuild(chain, writes);
    const zone = this.job.zone;
    const kept = new Map<MirrorElement, Root>();
    this.layers.forEach((layer, index) => {
      const link: ChainLink = { ancestor: layer.source, child: layer.child };
      const roots: Root[] = [];
      for (const source of backdropSources(link, styleOf, zone)) {
        let root = this.rootOf.get(source);
        if (!root || !layer.roots.includes(root)) {
          const node = cloneTree(source, this.job);
          if (!node) continue;
          root = { source, node, pin: null };
        }
        roots.push(root);
        kept.set(source, root);
      }
      const changed =
        roots.length !== layer.roots.length ||
        roots.some((root, at) => root !== layer.roots[at]);
      layer.roots = roots;
      if (changed || !same) {
        const inner = index > 0 ? this.layers[index - 1]!.node : null;
        const node = layer.node;
        writes.push(() => {
          const wanted: MirrorNode[] = roots.map((root) => root.node);
          if (inner) wanted.push(inner);
          arrange(node, wanted);
        });
      }
    });
    this.rootOf = kept;

    // Behind the outermost ancestor: the page's own colour, when the chain
    // reaches the page.
    const top = this.layers[this.layers.length - 1];
    const tag = top?.source.tagName.toUpperCase();
    let color = '';
    const onPage = tag === 'BODY' || tag === 'HTML';
    this.rigid =
      !!top &&
      !onPage &&
      alphaOf(styleOf(top.source).backgroundColor) >= 0.999 &&
      !chain.some(({ child }) =>
        /sticky|fixed/.test(styleOf(child).position ?? '')
      );
    if (onPage) {
      const rootColor = document.documentElement
        ? styleOf(document.documentElement).backgroundColor
        : undefined;
      const bodyColor = document.body
        ? styleOf(document.body).backgroundColor
        : undefined;
      color =
        alphaOf(rootColor) > 0
          ? rootColor!
          : alphaOf(bodyColor) > 0
            ? bodyColor!
            : 'Canvas';
    }
    if (color !== this.backingColor) {
      this.backingColor = color;
      const backing = this.backing;
      if (backing) {
        writes.push(() => {
          backing.style.setProperty('background-color', color || 'transparent');
        });
      }
    }
  }

  /** Starts over with a fresh stage and one layer per ancestor. */
  private rebuild(chain: ChainLink[], writes: MirrorWrite[]): void {
    const document = page.document!;
    this.job.pinned = false;
    const stage = document.createElement('div');
    stage.setAttribute(MIRROR_ATTRIBUTE, '');
    stage.setAttribute('aria-hidden', 'true');
    stage.setAttribute('inert', '');
    stage.setAttribute('style', STAGE_STYLE);
    this.fit(stage);
    const backing = document.createElement('div');
    backing.setAttribute('style', 'position:absolute;left:0;top:0');
    stage.appendChild(backing);
    this.layers = chain.map((link) => {
      const node = document.createElement('div');
      node.setAttribute('style', LAYER_STYLE);
      return {
        source: link.ancestor,
        child: link.child,
        node,
        roots: [],
        pin: null,
        decor: '',
        solid: null,
      };
    });
    this.layerOf.clear();
    for (const layer of this.layers) this.layerOf.set(layer.source, layer);
    this.rootOf.clear();
    this.job.copies = new WeakMap();
    this.job.stubs = new WeakMap();
    this.job.budget.left = MIRROR_LIMITS.copies;
    this.pictures = [];
    this.dirtyParents.clear();
    this.dirtyWholes.clear();
    this.dirtyDecor.clear();
    this.stage = stage;
    // Every copy of a new stage is counted against a full budget.
    this.counted = true;
    this.backing = backing;
    this.backingColor = '\u0000';
    this.size = { width: 0, height: 0 };
    const top = this.layers[this.layers.length - 1];
    if (top) stage.appendChild(top.node);
    const host = this.host;
    writes.push(() => {
      this.sweep();
      host.appendChild(stage);
    });
  }

  /** Gives each layer the paint of its ancestor. */
  private decorate(glass: Box, writes: MirrorWrite[]): void {
    const width = glass.right - glass.left;
    const height = glass.bottom - glass.top;
    if (width !== this.size.width || height !== this.size.height) {
      this.size = { width, height };
      const backing = this.backing;
      if (backing) {
        writes.push(() => {
          backing.style.setProperty('width', px(width));
          backing.style.setProperty('height', px(height));
        });
      }
    }
    for (const layer of this.layers) {
      if (layer.decor && !this.dirtyDecor.has(layer)) continue;
      const decor = readDecor(layer.source);
      const key = decor.map(([name, value]) => `${name}:${value}`).join(';');
      // The chain of ancestors stops at the first solid one that covers the
      // glass. When a background turns solid or stops being so, the chain
      // may end elsewhere: look again on the next pass.
      const background = decor.find(([name]) => name === 'background-color');
      const solid = alphaOf(background?.[1]) >= 0.999;
      if (layer.solid !== null && layer.solid !== solid) {
        this.stale = true;
        wake();
      }
      layer.solid = solid;
      if (key === layer.decor) continue;
      layer.decor = key;
      const node = layer.node;
      writes.push(() => {
        for (const [name, value] of decor) node.style.setProperty(name, value);
      });
    }
    this.dirtyDecor.clear();
  }

  /** Measures where every layer and copy belongs, and moves the ones that are elsewhere. */
  private pin(glass: Box, writes: MirrorWrite[]): void {
    // An ancestor with a `scale` draws everything in it larger or smaller,
    // the glass and this mirror included. Each layer is given the scale of
    // its ancestor over that of the box it sits in, and everything in a
    // layer is placed in that ancestor's own px, so nothing is scaled twice.
    let parentScale = scaleOf(this.anchor, glass.right - glass.left);
    let originLeft = glass.left;
    let originTop = glass.top;
    for (let index = this.layers.length - 1; index >= 0; index--) {
      const layer = this.layers[index]!;
      const source = layer.source;
      const rect = source.getBoundingClientRect();
      const size = layoutSize(source);
      const scale = scaleOf(source, rect.width);
      const pin: Pin = {
        x: (rect.left - originLeft) / parentScale,
        y: (rect.top - originTop) / parentScale,
        width: size.width,
        height: size.height,
        scale: scale / parentScale,
      };
      if (!samePin(layer.pin, pin)) {
        layer.pin = pin;
        const node = layer.node;
        writes.push(() => placeLayer(node, pin));
      }
      // Children are placed from the inside of the ancestor's border.
      originLeft = rect.left + (source.clientLeft || 0) * scale;
      originTop = rect.top + (source.clientTop || 0) * scale;
      parentScale = scale;
      for (const root of layer.roots) {
        const box = root.source.getBoundingClientRect();
        const held = layoutSize(root.source);
        const local: MirrorRect = {
          left: (box.left - originLeft) / scale,
          top: (box.top - originTop) / scale,
          width: box.width / scale,
          height: box.height / scale,
        };
        const [left, top] = layoutCorner(local, held, styleOf(root.source));
        const place: Pin = {
          x: left,
          y: top,
          width: held.width,
          height: held.height,
        };
        if (samePin(root.pin, place)) continue;
        root.pin = place;
        const node = root.node;
        writes.push(() => placeRoot(node, place));
      }
    }
  }
}

const mirrors = new Set<Mirror>();
let frame = 0;
let quietAt = 0;
let listening = false;

const clock = (): number =>
  (globalThis as { performance?: { now(): number } }).performance?.now() ??
  Date.now();

/**
 * Measures the given mirrors, all of them before any writes, then writes
 * what they found. Returns whether an animation runs on the page.
 */
function measureAndWrite(these: Iterable<Mirror>, now: number): boolean {
  const plans: Array<[Mirror, MirrorWrite[] | null]> = [];
  const { moving, running } = movingElements();
  for (const mirror of these) {
    try {
      plans.push([mirror, mirror.measure(now, moving)]);
    } catch (error) {
      // A page the mirror cannot read draws its glass without one.
      mirror.fault = String(error);
      plans.push([mirror, null]);
    }
  }
  for (const [mirror, writes] of plans) {
    if (!writes) continue;
    for (const write of writes) {
      try {
        write();
      } catch (error) {
        // One failed change must not stop the others.
        mirror.fault = String(error);
      }
    }
  }
  return running;
}

function runPass(): void {
  frame = 0;
  const now = Date.now();
  const running = measureAndWrite(mirrors, now);
  // An animation one of the copies follows keeps the pass running.
  if (running) {
    for (const mirror of mirrors) {
      if (mirror.following()) {
        quietAt = Math.max(quietAt, now + 100);
        break;
      }
    }
  }
  // So does a canvas or a playing video behind a glass: its copy is a
  // picture, and only a pass takes a new one.
  for (const mirror of mirrors) {
    if (mirror.painting()) {
      quietAt = Math.max(quietAt, now + 100);
      break;
    }
  }
  if (now < quietAt) {
    schedule();
    return;
  }
  // The page went quiet. Tidy up what moved since the last full pass.
  let more = false;
  for (const mirror of mirrors) more = mirror.unsettled() || more;
  if (more) {
    quietAt = now + 1;
    schedule();
  }
}

function schedule(): void {
  if (frame || !mirrors.size) return;
  const raf = page.requestAnimationFrame;
  frame =
    typeof raf === 'function'
      ? raf(runPass)
      : (page.setTimeout(runPass, 16) as unknown as number);
}

/** Runs the measuring pass on the next frame, and for a short while after. */
function wake(): void {
  quietAt = Date.now() + MIRROR_LIMITS.burst;
  schedule();
}

/** The elements of the mirrors' own layers, whose styles change with their state. */
const ownLayers = new WeakSet<object>();

/** What scrolls in the page now, and until when it counts as scrolling. */
const scrolling = new Map<MirrorNode, number>();

let forget: unknown = null;

/** Drops the scrollers that rest, so that one that left the page is not kept. */
function forgetScrolls(): void {
  forget = null;
  const now = clock();
  for (const [source, until] of scrolling) {
    if (until <= now) scrolling.delete(source);
  }
  if (scrolling.size) {
    forget = page.setTimeout(forgetScrolls, MIRROR_LIMITS.rest);
  }
}

const onScroll = (event: MirrorEvent): void => {
  const target = event.target as MirrorNode | null;
  if (!target) return;
  const now = clock();
  // WebKit also tells of the scroll a mirror gives its own copy.
  if (!isGecko()) {
    for (const mirror of mirrors) if (mirror.host.contains(target)) return;
  }
  scrolling.set(target, now + MIRROR_LIMITS.rest);
  forget ??= page.setTimeout(forgetScrolls, MIRROR_LIMITS.rest);
  // Every mirror reads the layout before one of them changes a style.
  const heeded = new Set([...mirrors].filter((each) => each.heeds(target)));
  let pass = false;
  for (const mirror of mirrors) {
    pass = mirror.scrolled(target, heeded.has(mirror)) || pass;
  }
  if (pass) wake();
};

const onInput = (event: MirrorEvent): void => {
  const target = event.target as MirrorNode | null;
  if (!target) return;
  let pass = false;
  for (const mirror of mirrors) pass = mirror.typed(target) || pass;
  if (pass) wake();
};

const onLayout = (): void => {
  for (const mirror of mirrors) mirror.touch(true);
  wake();
};

const onSettle = (event: MirrorEvent): void => {
  const target = event.target as MirrorNode | null;
  // The fade of a copy that comes back changes nothing behind a glass.
  for (const mirror of mirrors) {
    if (target && mirror.anchor.contains(target)) return;
  }
  for (const mirror of mirrors) mirror.touch(false);
  wake();
};

const CAPTURE = { capture: true, passive: true };

// What tends to start an animation. An animation started from script alone
// sends no event, so it is picked up with the next of these.
const WAKING = [
  'animationstart',
  'transitionrun',
  'pointerdown',
  'pointerup',
  'keydown',
];

function listen(): void {
  const document = page.document;
  if (listening || !document) return;
  listening = true;
  document.addEventListener('scroll', onScroll, CAPTURE);
  document.addEventListener('input', onInput, CAPTURE);
  document.addEventListener('change', onInput, CAPTURE);
  document.addEventListener('load', onSettle, CAPTURE);
  document.addEventListener('transitionend', onSettle, CAPTURE);
  document.addEventListener('animationend', onSettle, CAPTURE);
  for (const type of WAKING) document.addEventListener(type, wake, CAPTURE);
  page.addEventListener?.('resize', onLayout, { passive: true });
}

function unlisten(): void {
  const document = page.document;
  if (!listening || !document) return;
  listening = false;
  scrolling.clear();
  if (forget !== null) page.clearTimeout(forget as never);
  forget = null;
  document.removeEventListener('scroll', onScroll, CAPTURE);
  document.removeEventListener('input', onInput, CAPTURE);
  document.removeEventListener('change', onInput, CAPTURE);
  document.removeEventListener('load', onSettle, CAPTURE);
  document.removeEventListener('transitionend', onSettle, CAPTURE);
  document.removeEventListener('animationend', onSettle, CAPTURE);
  for (const type of WAKING) document.removeEventListener(type, wake, CAPTURE);
  page.removeEventListener?.('resize', onLayout);
  if (frame) {
    if (typeof page.cancelAnimationFrame === 'function') {
      page.cancelAnimationFrame(frame);
    }
    frame = 0;
  }
}

/** A mirror in the page. */
export interface MirrorHandle {
  /**
   * Copies the backdrop now, not on the next frame, and reports the state it
   * reaches before it returns. Called from a layout effect, the glass is
   * drawn with its copy in the first frame it is on the page, where it would
   * otherwise show one frame of blurred, unbent backdrop.
   */
  prime(): void;
  /**
   * Draws the copy `shrink` times smaller than the page, for a host that is
   * that much smaller than the glass and scaled back up by an ancestor.
   */
  setShrink(shrink: number): void;
  /**
   * Says how far the anchor reaches past the glass on every side, in px, as
   * the layer of frosted glass does. That room does not count toward the
   * largest glass a mirror takes.
   */
  setRoom(room: number): void;
  /** Removes every copy and stops watching the page. */
  destroy(): void;
}

/**
 * Starts mirroring what is behind `anchor` into `host`, an element that fills
 * the anchor. `onState` hears when the copy is ready to show and when the
 * mirror gives up, which it does for a glass or a backdrop too large to copy.
 * Returns null where the page cannot hold a mirror.
 */
export function mountMirror(
  anchor: unknown,
  host: unknown,
  onState: (state: MirrorState) => void
): MirrorHandle | null {
  if (
    !page.document?.body ||
    typeof page.getComputedStyle !== 'function' ||
    typeof page.MutationObserver !== 'function'
  ) {
    return null;
  }
  const mirror = new Mirror(
    anchor as MirrorElement,
    host as MirrorElement,
    onState
  );
  mirrors.add(mirror);
  for (const layer of [mirror.anchor, mirror.host, mirror.host.parentNode]) {
    if (layer) ownLayers.add(layer);
  }
  retainMirrorFilters();
  addSheet();
  listen();
  wake();
  return {
    prime() {
      if (!mirrors.has(mirror)) return;
      mirror.waitForScroll();
      // Only this mirror: many glass views that come to the page together
      // would otherwise each measure all the others again. The pass that
      // waits for the next frame looks after the rest.
      measureAndWrite([mirror], Date.now());
    },
    setShrink: (shrink) => mirror.setShrink(shrink),
    setRoom: (room) => mirror.setRoom(room),
    destroy() {
      if (!mirrors.delete(mirror)) return;
      mirror.destroy();
      releaseMirrorFilters();
      if (mirrors.size) return;
      unlisten();
      removeSheet();
    },
  };
}

/** What one mirror holds, for tests. */
export interface MirrorReport {
  state: MirrorState;
  /** The ancestors of the glass the mirror has a layer for. */
  layers: number;
  /** The children of those ancestors it copies. */
  roots: number;
  /** How many copies it may still make before it is too large. */
  budget: number;
  /** The last error a pass of this mirror ran into, if any. */
  fault: string | null;
}

/**
 * How many times smaller than the glass a mirror is drawn under a blur of
 * `blur` px, before it is scaled back up. A blur hides detail finer than its
 * radius, so the copy keeps a few pixels per px of radius and no more. That
 * matters in WebKit, which draws SVG filters on the CPU at the size of the
 * filtered element: at 3 device pixels per px, half the size is a quarter of
 * the work. Other engines draw the filter at the final size either way, so
 * they get 1.
 */
export function mirrorShrink(blur: number, frosted = false): number {
  if ((isGecko() && !MIRROR_LIMITS.shrinkGecko) || !(blur > 0)) return 1;
  const ratio = (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
  const dpr = ratio && ratio > 0 ? ratio : 1;
  // Frosted glass shows its sharper picture at under a third of its weight,
  // through a far wider blur. A pixel per px is all of it that can be told.
  const most = frosted ? Math.min(MIRROR_LIMITS.frostDensity, dpr) : dpr;
  const density = Math.min(
    Math.max(MIRROR_LIMITS.samples / blur, MIRROR_LIMITS.density),
    most
  );
  const shrink = Math.round((dpr / density) * 4) / 4;
  return shrink < 1.25 ? 1 : shrink;
}

/**
 * The blur to ask for on a mirror drawn `shrink` times smaller, in px of the
 * smaller mirror, so that it looks blurred by `blur` px once scaled back up.
 * Drawing small and scaling up softens by itself, and `MIRROR_LIMITS.softening`
 * takes that much off. In Safari on an iPhone simulator, clear glass (2 px)
 * drawn at a third of its size measured about 2.4 px, and the next step down
 * about 1.5 px.
 */
export function mirrorBlur(blur: number, shrink: number): number {
  if (shrink === 1 || !(blur > 0)) return Math.max(blur, 0);
  const ratio = (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
  const dpr = ratio && ratio > 0 ? ratio : 1;
  const lost = (MIRROR_LIMITS.softening * shrink) / dpr;
  return Math.sqrt(Math.max(blur * blur - lost * lost, 0)) / shrink;
}

/** A report for every mirror in the page. */
export const mirrorReports = (): MirrorReport[] =>
  Array.from(mirrors, (mirror) => mirror.report());

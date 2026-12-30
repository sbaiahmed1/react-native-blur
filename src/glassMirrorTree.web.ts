/**
 * The reading half of the glass mirror: which elements paint behind a piece
 * of glass, and how to copy them so the copy is safe to leave in the page.
 * Nothing in here touches a browser global, so the tests run it on a small
 * fake DOM.
 */
import { ELEMENT_NODE, TEXT_NODE } from './glassMirrorDom.web';
import type {
  ComputedStyle,
  MirrorCanvas,
  MirrorControl,
  MirrorElement,
  MirrorNode,
  MirrorRect,
} from './glassMirrorDom.web';

/** A rectangle by its edges, in viewport px. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const boxOf = (rect: MirrorRect): Box => ({
  left: rect.left,
  top: rect.top,
  right: rect.left + rect.width,
  bottom: rect.top + rect.height,
});

export const grown = (box: Box, margin: number): Box => ({
  left: box.left - margin,
  top: box.top - margin,
  right: box.right + margin,
  bottom: box.bottom + margin,
});

export const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export const covers = (outer: Box, inner: Box): boolean =>
  outer.left <= inner.left &&
  outer.top <= inner.top &&
  outer.right >= inner.right &&
  outer.bottom >= inner.bottom;

/**
 * Where an element can paint: its border box, grown by the content that
 * overflows it to the right and to the bottom. A box that only scrolls is
 * counted too large, which costs a copy and never loses one.
 *
 * What overflows to the left or the top is not counted: `scrollWidth` and
 * `scrollHeight` leave it out, and nothing else tells of it short of a walk
 * over every descendant, for every sibling this is asked of. So a child drawn
 * above or left of a parent that is itself outside the zone, by a negative
 * offset or a transform, is not copied.
 */
export function reach(element: MirrorElement): Box {
  const box = boxOf(element.getBoundingClientRect());
  const extraX = (element.scrollWidth || 0) - (element.clientWidth || 0);
  const extraY = (element.scrollHeight || 0) - (element.clientHeight || 0);
  if (extraX > 0) box.right += extraX;
  if (extraY > 0) box.bottom += extraY;
  return box;
}

export type StyleOf = (element: MirrorElement) => ComputedStyle;

/** The alpha of a computed CSS colour, 1 when it has none written. */
export function alphaOf(color: string | undefined): number {
  if (!color || color === 'transparent') return 0;
  const slash = /\/\s*([\d.]+)(%?)\s*\)\s*$/.exec(color);
  if (slash) return Number(slash[1]) / (slash[2] ? 100 : 1);
  const legacy = /^rgba\(([^)]*)\)$/.exec(color);
  if (legacy) {
    const parts = legacy[1]!.split(',');
    if (parts.length === 4) return Number(parts[3]);
  }
  return 1;
}

/**
 * Where an element sits in the paint order of its siblings: the layer it
 * paints in, then its z-index. Negative z-index first, then boxes in the flow,
 * then positioned boxes, then positive z-index.
 */
export type PaintRank = readonly [layer: number, z: number];

export function paintRank(style: ComputedStyle, item = false): PaintRank {
  const positioned = (style.position ?? 'static') !== 'static';
  // A z-index counts on a positioned box and on an item of a flex or grid
  // container (`item`). On any other box the browser ignores it, and the
  // computed style gives the number all the same.
  const z = positioned || item ? Number.parseInt(style.zIndex ?? '', 10) : NaN;
  if (Number.isFinite(z) && z !== 0) return z < 0 ? [0, z] : [3, z];
  // A box that makes a stacking context paints with the positioned ones.
  const stacks =
    Number.isFinite(z) ||
    Number(style.opacity ?? 1) < 1 ||
    (style.transform ?? 'none') !== 'none' ||
    (style.filter ?? 'none') !== 'none';
  return positioned || stacks ? [2, 0] : [1, 0];
}

/** Whether a sibling at `index` with rank `a` paints before one at `otherIndex` with rank `b`. */
export function paintsBefore(
  a: PaintRank,
  index: number,
  b: PaintRank,
  otherIndex: number
): boolean {
  if (a[0] !== b[0]) return a[0] < b[0];
  if (a[1] !== b[1]) return a[1] < b[1];
  return index < otherIndex;
}

/** One step up from the glass: an ancestor, and its child on the way to the glass. */
export interface ChainLink {
  ancestor: MirrorElement;
  child: MirrorElement;
}

const MAX_CHAIN = 64;

const isPageRoot = (element: MirrorElement): boolean => {
  const tag = element.tagName.toUpperCase();
  return tag === 'BODY' || tag === 'HTML';
};

/**
 * The ancestors of `anchor` whose own paint and earlier children can show
 * behind the glass, nearest first. The chain stops at the first ancestor
 * whose solid background covers the glass, since nothing behind that one
 * shows, and at the page's body.
 */
export function backdropChain(
  anchor: MirrorElement,
  styleOf: StyleOf,
  glass: Box
): ChainLink[] {
  const chain: ChainLink[] = [];
  let child = anchor;
  let ancestor = anchor.parentNode;
  while (ancestor && ancestor.nodeType === ELEMENT_NODE) {
    chain.push({ ancestor, child });
    if (isPageRoot(ancestor) || chain.length >= MAX_CHAIN) break;
    const style = styleOf(ancestor);
    if (
      alphaOf(style.backgroundColor) >= 0.999 &&
      covers(boxOf(ancestor.getBoundingClientRect()), glass)
    ) {
      break;
    }
    child = ancestor;
    ancestor = ancestor.parentNode;
  }
  return chain;
}

/** How an element is copied. */
export type CloneKind =
  /** Not copied at all. */
  | 'skip'
  /** Copied as an empty box of the same size. */
  | 'box'
  /** Copied as a canvas holding a picture of it. */
  | 'picture'
  /** Copied whole, never pruned inside. */
  | 'whole'
  /** Copied child by child, pruned to what is near the glass. */
  | 'element';

const SKIPPED = new Set([
  'SCRIPT',
  'STYLE',
  'LINK',
  'META',
  'TITLE',
  'BASE',
  'HEAD',
  'TEMPLATE',
  'NOSCRIPT',
  'AUDIO',
  'DIALOG',
  'SOURCE',
  'TRACK',
  'PARAM',
]);
// A second copy of one of these would load or run something twice.
const BOXED = new Set(['IFRAME', 'FRAME', 'OBJECT', 'EMBED']);
const PICTURED = new Set(['CANVAS', 'VIDEO']);
const WHOLE = new Set(['SVG', 'PICTURE', 'SELECT', 'TEXTAREA', 'MATH']);

export function cloneKind(element: MirrorElement): CloneKind {
  const tag = element.tagName.toUpperCase();
  if (SKIPPED.has(tag)) return 'skip';
  if (PICTURED.has(tag)) return 'picture';
  if (WHOLE.has(tag)) return 'whole';
  // A custom element would run its own code again in the copy.
  if (BOXED.has(tag) || tag.includes('-')) return 'box';
  return 'element';
}

/** The attribute that marks the root of a mirror, on every copy of the page a glass holds. */
export const MIRROR_ATTRIBUTE = 'data-rnblur-mirror';

/**
 * The attribute on the copy of a box that scrolls, where copies must not
 * scroll by themselves (`CloneJob.flat`). Its value is `gutter` when the
 * original keeps room for a scrollbar.
 */
export const SCROLL_ATTRIBUTE = 'data-rnblur-scroll';

const DROPPED = new Set([
  'id',
  'name',
  'tabindex',
  'autofocus',
  'accesskey',
  'contenteditable',
  'for',
  'form',
  'loading',
  'autoplay',
  'data-testid',
  'nonce',
  'itemprop',
  'itemscope',
  'itemtype',
  'popover',
]);

/**
 * Whether a copy must not carry this attribute: ones that have to be unique
 * in a page, ones that make an element reachable, and inline event handlers.
 */
export const isDroppedAttribute = (name: string): boolean => {
  const lower = name.toLowerCase();
  return DROPPED.has(lower) || lower.startsWith('on');
};

function eachElement(
  root: MirrorElement,
  visit: (element: MirrorElement) => void
): void {
  visit(root);
  for (let node = root.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === ELEMENT_NODE) {
      eachElement(node as MirrorElement, visit);
    }
  }
}

/**
 * The `form` attribute of every copied form control: the id of a form that
 * does not exist. Without it a copy inside a `<form>` belongs to that form,
 * where it is counted, validated and submitted with the real controls.
 */
export const MIRROR_NO_FORM = 'rnblur-mirror-no-form';

const FORM_CONTROLS = new Set([
  'INPUT',
  'SELECT',
  'TEXTAREA',
  'BUTTON',
  'FIELDSET',
  'OUTPUT',
  'OBJECT',
]);

function sanitizeOne(element: MirrorElement): void {
  const attributes = element.attributes;
  const dropped: string[] = [];
  for (let index = 0; index < attributes.length; index++) {
    const name = attributes[index]?.name;
    if (name && isDroppedAttribute(name)) dropped.push(name);
  }
  for (const name of dropped) element.removeAttribute(name);
  if (FORM_CONTROLS.has(element.tagName.toUpperCase())) {
    element.setAttribute('form', MIRROR_NO_FORM);
  }
}

/** Strips from a copy what only the original may carry. `deep` does the same for everything inside it. */
export function sanitize(element: MirrorElement, deep = false): void {
  if (deep) eachElement(element, sanitizeOne);
  else sanitizeOne(element);
}

/**
 * Copies one attribute of an original to its copy after it changed. Returns
 * false for an attribute a copy never carries.
 */
export function syncAttribute(
  source: MirrorElement,
  copy: MirrorElement,
  name: string
): boolean {
  if (isDroppedAttribute(name)) return false;
  const lower = name.toLowerCase();
  if (lower === 'value' && isSecret(source)) {
    // React writes what is typed into a controlled input to its `value`
    // attribute. A secret stays out of the copy this way too.
    if (copy.getAttribute(name) !== null) copy.removeAttribute(name);
    return false;
  }
  const value = source.getAttribute(name);
  if (value === null) copy.removeAttribute(name);
  else copy.setAttribute(name, value);
  // A field that turns into a secret one, or back, takes its value with it.
  if (lower === 'type' || lower === 'autocomplete') {
    copyControlState(source, copy);
  }
  return true;
}

const SECRET_AUTOCOMPLETE =
  /(^|\s)(current-password|new-password|one-time-code|cc-[a-z-]+)(\s|$)/;

/**
 * Whether what is typed into a control stays in that control: a password, a
 * one-time code or card details, by the control's type or its `autocomplete`.
 */
export function isSecret(element: MirrorElement): boolean {
  if (element.tagName.toUpperCase() !== 'INPUT') return false;
  const type = (
    (element as MirrorControl).type ??
    element.getAttribute('type') ??
    ''
  ).toLowerCase();
  if (type === 'password') return true;
  const hint = (element.getAttribute('autocomplete') ?? '').toLowerCase();
  return SECRET_AUTOCOMPLETE.test(hint);
}

/** The size a box takes in its parent's layout, in px. */
export interface BoxSize {
  width: number;
  height: number;
}

export function layoutSize(element: MirrorElement): BoxSize {
  const { offsetWidth, offsetHeight } = element;
  if (typeof offsetWidth === 'number' && typeof offsetHeight === 'number') {
    return { width: offsetWidth, height: offsetHeight };
  }
  // SVG and MathML elements have no offset size.
  const rect = element.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

/** Pins the size of a copy, so it takes the room of its original without the original's content. */
export function holdSize(copy: MirrorElement, size: BoxSize): void {
  copy.style.setProperty('box-sizing', 'border-box', 'important');
  copy.style.setProperty('width', `${size.width}px`, 'important');
  copy.style.setProperty('height', `${size.height}px`, 'important');
}

const BLOCK_DISPLAYS = new Set([
  'block',
  'flex',
  'grid',
  'flow-root',
  'list-item',
  'inline-block',
  'inline-flex',
  'inline-grid',
]);

const hasElementChild = (element: MirrorElement): boolean => {
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === ELEMENT_NODE) return true;
  }
  return false;
};

/** Thrown when a backdrop needs more copies than a mirror may hold. */
export class MirrorTooLarge extends Error {
  constructor() {
    super('The backdrop of this glass is too large to mirror.');
    this.name = 'MirrorTooLarge';
  }
}

/** What one mirror keeps while it copies. */
export interface CloneJob {
  /** Set once an original was found that keeps its own place in a scroll: a sticky or a fixed one. */
  pinned?: boolean;
  styleOf: StyleOf;
  /** Children that reach into this box are copied whole. */
  zone: Box;
  /** Children copied whole that no longer reach into this box become empty boxes again. */
  far: Box;
  /** Another glass's mirror is copied only when that glass reaches into this box. */
  near: Box;
  /** Original to copy, for every node the mirror holds. */
  copies: WeakMap<object, MirrorNode>;
  /** The copies that are empty boxes, with the size they hold. */
  stubs: WeakMap<object, BoxSize>;
  /** How many more copies this mirror may make. */
  budget: { left: number };
  /**
   * The copies made in the pass that is running. Each was counted and pruned
   * as it was made, so a full pass, which counts every copy the mirror
   * keeps, leaves these out: counted twice, a new part of the page would
   * be too large at half the size.
   */
  fresh: WeakSet<object>;
  /** Scrolled originals and their copies, to scroll once the copies are in the page. */
  scrolled: Array<[source: MirrorElement, copy: MirrorElement]>;
  /** Canvases and videos with the canvas that shows them, to draw once the copies are in the page. */
  pictures: Array<[source: MirrorCanvas, copy: MirrorCanvas]>;
  /**
   * Whether copies must stay in one paint layer. WebKit draws a box that
   * scrolls, and one with a 3D transform, in a layer of its own, which an SVG
   * filter on an ancestor does not reach.
   */
  flat: boolean;
  createElement(name: string): MirrorElement;
}

function spend(job: CloneJob, count = 1): void {
  if (job.budget.left < count) throw new MirrorTooLarge();
  job.budget.left -= count;
}

/** How many elements a copy that is made whole holds: itself and all inside it. */
export function wholeSize(element: MirrorElement): number {
  let count = 0;
  eachElement(element, () => {
    count += 1;
  });
  return count;
}

/**
 * Counts a copy the mirror keeps against its budget, as a full pass does for
 * every one: one for the copy, and for a copy made whole, one for everything
 * inside it. What is inside any other copy is counted where it is looked at.
 */
export function recount(
  source: MirrorElement,
  copy: MirrorElement,
  job: CloneJob
): void {
  spend(job, cloneKind(source) === 'whole' ? wholeSize(copy) : 1);
}

const isStage = (element: MirrorElement): boolean =>
  element.getAttribute(MIRROR_ATTRIBUTE) !== null;

/**
 * Whether a child of a copied element is copied with its content. One with no
 * element inside costs the same either way. One that does not reach the zone
 * becomes an empty box, when its display lets an empty box of a fixed size
 * take its place in the layout.
 */
export function wantsContent(element: MirrorElement, job: CloneJob): boolean {
  if (!hasElementChild(element)) return true;
  if (overlaps(reach(element), job.zone)) return true;
  return !BLOCK_DISPLAYS.has(job.styleOf(element).display ?? '');
}

/** Whether a child copied with its content is far enough from the glass to become an empty box again. */
export function wantsStub(element: MirrorElement, job: CloneJob): boolean {
  if (!hasElementChild(element)) return false;
  if (overlaps(reach(element), job.far)) return false;
  return BLOCK_DISPLAYS.has(job.styleOf(element).display ?? '');
}

/** An empty copy of `source` that holds its size. */
export function stubFor(source: MirrorElement, job: CloneJob): MirrorElement {
  spend(job);
  const stub = source.cloneNode(false) as MirrorElement;
  sanitize(stub);
  flatten(source, stub, job);
  const size = layoutSize(source);
  holdSize(stub, size);
  job.copies.set(source, stub);
  job.fresh.add(stub);
  job.stubs.set(stub, size);
  return stub;
}

/** An empty `<div>` with the classes, inline style and size of `source`. */
function boxFor(source: MirrorElement, job: CloneJob): MirrorElement {
  spend(job);
  const box = job.createElement('div');
  for (const name of ['class', 'style']) {
    const value = source.getAttribute(name);
    if (value !== null) box.setAttribute(name, value);
  }
  flatten(source, box, job);
  holdSize(box, layoutSize(source));
  job.copies.set(source, box);
  job.fresh.add(box);
  return box;
}

/**
 * Gives the canvas that shows a canvas or a video the pixels of its original:
 * those of the canvas, or of the frame the video plays. A video knows the
 * size of its frame only once its metadata has loaded, and is 1 by 1 until
 * then, so this is asked again before every drawing. Setting the size of a
 * canvas clears it, which is why it is only set when it changed.
 */
export function fitPicture(source: MirrorCanvas, copy: MirrorCanvas): void {
  const video = source.tagName.toUpperCase() === 'VIDEO';
  const width = (video ? source.videoWidth : source.width) || 1;
  const height = (video ? source.videoHeight : source.height) || 1;
  if (copy.width !== width) copy.width = width;
  if (copy.height !== height) copy.height = height;
}

/** A canvas that will show the pixels of a canvas or the current frame of a video. */
function pictureFor(source: MirrorElement, job: CloneJob): MirrorElement {
  spend(job);
  const original = source as MirrorCanvas;
  const video = source.tagName.toUpperCase() === 'VIDEO';
  const copy = job.createElement('canvas') as MirrorCanvas;
  for (const name of ['class', 'style']) {
    const value = source.getAttribute(name);
    if (value !== null) copy.setAttribute(name, value);
  }
  fitPicture(original, copy);
  flatten(source, copy, job);
  holdSize(copy, layoutSize(source));
  if (video) {
    // A video fits its frame into the box, a canvas stretches it.
    const fit = job.styleOf(source).objectFit;
    copy.style.setProperty('object-fit', fit || 'contain');
  }
  job.copies.set(source, copy);
  job.fresh.add(copy);
  job.pictures.push([original, copy]);
  return copy;
}

// The overflows a user can scroll, which is what WebKit draws in a layer of
// its own. `hidden` is not one of them, and the mark would change nothing for
// it: all the mark does is make the copy `overflow: hidden`.
const SCROLLS = new Set(['auto', 'scroll', 'overlay']);

/** The numbers of a computed `matrix()` or `matrix3d()`: 6, 16, or none for anything else. */
export function matrixValues(transform: string): number[] {
  const inside = /^matrix(?:3d)?\(([^)]*)\)$/.exec(transform.trim());
  if (!inside) return [];
  const values = inside[1]!.split(',').map(Number);
  return values.every(Number.isFinite) ? values : [];
}

/**
 * A computed transform as its 2D matrix, or null for none. WebKit reports a
 * 3D transform that leaves the plane alone, such as translateZ(0), as a 2D
 * matrix too, so the computed value cannot tell which transforms make a
 * layer: every one is written out flat.
 */
export function flatTransform(transform: string | undefined): string | null {
  if (!transform || transform === 'none') return null;
  const m = matrixValues(transform);
  if (m.length === 16) {
    return `matrix(${[m[0], m[1], m[4], m[5], m[12], m[13]].join(', ')})`;
  }
  return m.length === 6 ? `matrix(${m.join(', ')})` : null;
}

// What decides where the content of a box goes.
const LAYOUT: ReadonlyArray<readonly [css: string, computed: string]> = [
  ['display', 'display'],
  ['flex-direction', 'flexDirection'],
  ['flex-wrap', 'flexWrap'],
  ['align-items', 'alignItems'],
  ['align-content', 'alignContent'],
  ['justify-content', 'justifyContent'],
  ['row-gap', 'rowGap'],
  ['column-gap', 'columnGap'],
  ['padding-top', 'paddingTop'],
  ['padding-right', 'paddingRight'],
  ['padding-bottom', 'paddingBottom'],
  ['padding-left', 'paddingLeft'],
];

/**
 * The layout of an original with an id, for its copy. A copy has no id, so a
 * rule such as Expo's `#root { display: flex }` does not reach it.
 */
function layoutOfId(
  source: MirrorElement,
  job: CloneJob
): ((copy: MirrorElement) => void) | null {
  if (!source.getAttribute('id')) return null;
  const style = job.styleOf(source);
  // The copy of an iframe is a <div>, which takes no size as an inline box.
  const boxed = cloneKind(source) === 'box' && style.display === 'inline';
  const held = LAYOUT.map(
    ([css, name]) =>
      [css, boxed && name === 'display' ? 'inline-block' : style[name]] as const
  );
  return (copy) => {
    for (const [css, value] of held) {
      if (value) copy.style.setProperty(css, value, 'important');
    }
  };
}

/**
 * What keeps a copy in the same paint layer as the rest of the mirror, where
 * the engine needs that (`CloneJob.flat`): the copy of a box that scrolls is
 * marked for the page to stop it scrolling by itself, and a transform is
 * written out as its 2D part. Reads the original now and returns the change
 * to make to the copy, or null for none. Ask again when the original's class
 * or style changes.
 */
export function flattening(
  source: MirrorElement,
  job: CloneJob
): ((copy: MirrorElement) => void) | null {
  const layout = layoutOfId(source, job);
  if (!job.flat) return layout;
  // A copy of a copy: the original is flat already, and its mark came along.
  if (source.getAttribute(SCROLL_ATTRIBUTE) !== null) return layout;
  const style = job.styleOf(source);
  if (/sticky|fixed/.test(style.position ?? '')) job.pinned = true;
  const transform = flatTransform(style.transform);
  const scrolls =
    SCROLLS.has(style.overflowX ?? '') || SCROLLS.has(style.overflowY ?? '');
  let mark: string | null = null;
  if (scrolls) {
    // A scrollbar that takes room narrows the content of the original.
    const border =
      (Number.parseFloat(style.borderLeftWidth ?? '') || 0) +
      (Number.parseFloat(style.borderRightWidth ?? '') || 0);
    const gutter =
      typeof source.offsetWidth === 'number' &&
      source.offsetWidth - border - source.clientWidth > 0.5;
    mark = gutter ? 'gutter' : '';
  }
  return (copy) => {
    layout?.(copy);
    if (transform) copy.style.setProperty('transform', transform, 'important');
    else {
      // The original has no transform now. One written here for an earlier
      // class or animation would stay, and hold the copy out of place.
      const held = copy.style.getPropertyValue?.('transform');
      if (held && held !== 'none') copy.style.removeProperty('transform');
    }
    if (mark !== null) {
      if (copy.getAttribute(SCROLL_ATTRIBUTE) !== mark) {
        copy.setAttribute(SCROLL_ATTRIBUTE, mark);
      }
    } else if (copy.getAttribute(SCROLL_ATTRIBUTE) !== null) {
      copy.removeAttribute(SCROLL_ATTRIBUTE);
    }
  };
}

/** `flattening`, applied to the copy at once. */
export function flatten(
  source: MirrorElement,
  copy: MirrorElement,
  job: CloneJob
): void {
  flattening(source, job)?.(copy);
}

function copyControlState(source: MirrorElement, copy: MirrorElement): void {
  const tag = source.tagName.toUpperCase();
  if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return;
  const from = source as MirrorControl;
  const to = copy as MirrorControl;
  if (isSecret(source)) {
    // What is typed into a password field stays in that field.
    to.removeAttribute('value');
    to.value = '';
    return;
  }
  // A file input takes a value from the user alone: one set from script
  // throws. Its copy shows no file name, and nothing is behind that.
  const picksFiles =
    tag === 'INPUT' &&
    (source.getAttribute('type') ?? '').toLowerCase() === 'file';
  if (
    !picksFiles &&
    typeof from.value === 'string' &&
    to.value !== from.value
  ) {
    to.value = from.value;
  }
  if (typeof from.checked === 'boolean' && to.checked !== from.checked) {
    to.checked = from.checked;
  }
}

/**
 * Empties, in a copy that was made whole, every control whose value stays
 * with its original. A whole copy comes with all inside it, and cloning a
 * control takes what was typed into it along: a password field inside an
 * SVG's `foreignObject` would keep its password in the copy.
 */
function forgetSecrets(copy: MirrorElement): void {
  eachElement(copy, (element) => {
    if (!isSecret(element)) return;
    element.removeAttribute('value');
    (element as MirrorControl).value = '';
  });
}

/** Copies what the user typed or chose in a form control to its copy. */
export function syncControl(source: MirrorElement, copy: MirrorElement): void {
  copyControlState(source, copy);
}

/**
 * Copies `source` and what is inside it, as far as it reaches the zone.
 * Returns null for an element that is never copied. Throws `MirrorTooLarge`
 * when the mirror's budget runs out.
 */
export function cloneTree(
  source: MirrorElement,
  job: CloneJob
): MirrorElement | null {
  const kind = cloneKind(source);
  if (kind === 'skip') return null;
  if (kind === 'box') return boxFor(source, job);
  if (kind === 'picture') return pictureFor(source, job);
  if (kind === 'whole') {
    // All inside it comes with it and is counted with it, before any of it
    // is copied: a chart of thousands of paths is as much to copy, and to
    // copy again when it changes, as a list of thousands of rows.
    spend(job, wholeSize(source));
    const copy = source.cloneNode(true) as MirrorElement;
    sanitize(copy, true);
    copyControlState(source, copy);
    forgetSecrets(copy);
    flatten(source, copy, job);
    job.copies.set(source, copy);
    job.fresh.add(copy);
    return copy;
  }
  spend(job);
  const copy = source.cloneNode(false) as MirrorElement;
  sanitize(copy);
  copyControlState(source, copy);
  flatten(source, copy, job);
  job.copies.set(source, copy);
  job.fresh.add(copy);
  for (let child = source.firstChild; child; child = child.nextSibling) {
    const node = cloneChild(child, job);
    if (node) copy.appendChild(node);
  }
  if (source.scrollTop || source.scrollLeft) job.scrolled.push([source, copy]);
  return copy;
}

/**
 * Copies one child of a copied element: text as text, an element with its
 * content or as an empty box. Returns null for what is never copied.
 */
export function cloneChild(
  child: MirrorNode,
  job: CloneJob
): MirrorNode | null {
  if (child.nodeType === TEXT_NODE) {
    const text = child.cloneNode(false);
    job.copies.set(child, text);
    return text;
  }
  if (child.nodeType !== ELEMENT_NODE) return null;
  const element = child as MirrorElement;
  if (isStage(element)) {
    // The mirror of another glass. Copying each one into the next would
    // double the copies with every glass in a row, so it is copied only for
    // a glass that overlaps this one.
    const holder = element.parentNode;
    if (!holder || !overlaps(boxOf(holder.getBoundingClientRect()), job.near)) {
      return null;
    }
  }
  if (cloneKind(element) === 'element' && !wantsContent(element, job)) {
    return stubFor(element, job);
  }
  return cloneTree(element, job);
}

/** A sibling of the way to the glass that paints behind it. */
interface Found {
  element: MirrorElement;
  rank: PaintRank;
  index: number;
}

/**
 * The children of `link.ancestor` that paint before `link.child` and reach
 * the zone, in paint order.
 */
export function backdropSources(
  link: ChainLink,
  styleOf: StyleOf,
  zone: Box
): MirrorElement[] {
  const siblings: Array<[MirrorElement, number]> = [];
  let childIndex = -1;
  let index = 0;
  for (let node = link.ancestor.firstChild; node; node = node.nextSibling) {
    // Text that lies loose in an ancestor of the glass is not copied. A copy
    // is held in its layer by the place its original was measured at, and
    // text has no box of its own: it would take the ancestor's whole line
    // layout, with every sibling in it, to wrap it the same way. In
    // react-native-web text is always inside an element of its own.
    if (node.nodeType !== ELEMENT_NODE) continue;
    if (node === link.child) childIndex = index;
    else siblings.push([node as MirrorElement, index]);
    index += 1;
  }
  if (childIndex < 0) return [];
  const item = /flex|grid/.test(styleOf(link.ancestor).display ?? '');
  const childRank = paintRank(styleOf(link.child), item);
  const found: Found[] = [];
  for (const [element, at] of siblings) {
    if (cloneKind(element) === 'skip') continue;
    // The cheap test first: most siblings are nowhere near the glass.
    if (!overlaps(reach(element), zone)) continue;
    const rank = paintRank(styleOf(element), item);
    if (paintsBefore(rank, at, childRank, childIndex)) {
      found.push({ element, rank, index: at });
    }
  }
  found.sort((a, b) =>
    paintsBefore(a.rank, a.index, b.rank, b.index) ? -1 : 1
  );
  return found.map((entry) => entry.element);
}

/** A change to make to the copies, once every measurement of a frame is done. */
export type MirrorWrite = () => void;

/** Makes the children of `parent` exactly `wanted`, in that order. */
export function arrange(parent: MirrorElement, wanted: MirrorNode[]): void {
  const keep = new Set<MirrorNode>(wanted);
  let node = parent.firstChild;
  while (node) {
    const next = node.nextSibling;
    if (!keep.has(node)) parent.removeChild(node);
    node = next;
  }
  let cursor = parent.firstChild;
  for (const child of wanted) {
    if (child === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(child, cursor);
  }
}

/**
 * Brings the copy of `source` in line with it: a copy for every child that
 * has none, and with `deep`, content for the empty boxes that came near the
 * glass, empty boxes for the content that went far from it, and the same for
 * everything inside. Reads only. The changes go to `writes`.
 */
export function reconcile(
  source: MirrorElement,
  copy: MirrorElement,
  job: CloneJob,
  writes: MirrorWrite[],
  deep: boolean
): void {
  const wanted: MirrorNode[] = [];
  for (let child = source.firstChild; child; child = child.nextSibling) {
    let node = job.copies.get(child) ?? null;
    if (!node) {
      node = cloneChild(child, job);
    } else if (
      deep &&
      child.nodeType === ELEMENT_NODE &&
      // One made in this pass was counted and pruned as it was made.
      !job.fresh.has(node)
    ) {
      const element = child as MirrorElement;
      const held = node as MirrorElement;
      const size = job.stubs.get(held);
      if (size) {
        if (wantsContent(element, job)) {
          node = cloneTree(element, job);
        } else {
          spend(job);
          const now = layoutSize(element);
          if (now.width !== size.width || now.height !== size.height) {
            job.stubs.set(held, now);
            writes.push(() => holdSize(held, now));
          }
        }
      } else if (cloneKind(element) !== 'element') {
        recount(element, held, job);
        const flat = flattening(element, job);
        if (flat) writes.push(() => flat(held));
      } else if (wantsStub(element, job)) {
        node = stubFor(element, job);
      } else {
        spend(job);
        // A style can change with no mutation to tell of it, such as a rule
        // in a media query. A full pass looks again.
        const flat = flattening(element, job);
        if (flat) writes.push(() => flat(held));
        reconcile(element, held, job, writes, true);
      }
    }
    if (node) wanted.push(node);
  }
  writes.push(() => arrange(copy, wanted));
}

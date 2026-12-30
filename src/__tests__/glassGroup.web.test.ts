/**
 * GlassGroup on a page made of plain objects: where the pieces are is all the
 * group reads from the DOM, so the tests move them by hand and turn the frame
 * loop themselves.
 */
import type { GlassGroup, GlassPieceInfo } from '../glassGroup.web';
import { GLASS_LOOKS } from '../glassLook';
import type { GlassTint } from '../glassTint.web';
import { frostReach, tintAffine } from '../glassTone';
import type { Rgb } from '../glassTone';

const CLEAR = GLASS_LOOKS.clear.light;
const REGULAR = GLASS_LOOKS.regular.light;

/** A tint as the glass view hands it to its group. */
const tintOf = (rgb: Rgb, strength = 1): GlassTint => ({
  rgb,
  strength,
  affine: tintAffine(rgb, strength, CLEAR.tint),
  flat: [rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, strength],
});

// Loaded anew for every test: the frame loop and the filters of the page are
// kept by the modules.
let Group: typeof GlassGroup;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

class FakeElement {
  nodeType = 1;
  /** Whether the test wants it to be `position: fixed`. */
  fixed = false;
  listeners: Record<string, Array<() => void>> = {};
  getAnimations?: () => unknown[];
  // An image.
  src = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  style = { setProperty() {}, removeProperty() {} };
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  attributes: Record<string, string> = {};
  rect: Rect = { left: 0, top: 0, width: 0, height: 0 };
  clientLeft = 0;
  clientTop = 0;
  scrollLeft = 0;
  scrollTop = 0;
  // A canvas.
  width = 0;
  height = 0;

  constructor(public name = 'div') {}

  get isConnected(): boolean {
    if (this.parentNode) return this.parentNode.isConnected;
    return this.name === 'body' || this.name === '#document';
  }
  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get offsetParent(): FakeElement | null {
    return this.parentNode;
  }
  get clientWidth() {
    return Math.round(this.rect.width);
  }
  get clientHeight() {
    return Math.round(this.rect.height);
  }
  get offsetWidth() {
    return Math.round(this.rect.width);
  }
  get offsetHeight() {
    return Math.round(this.rect.height);
  }
  get id() {
    return this.attributes.id ?? '';
  }
  appendChild(child: FakeElement) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child: FakeElement) {
    this.children = this.children.filter((other) => other !== child);
    child.parentNode = null;
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  setAttributeNS(_namespace: string | null, name: string, value: string) {
    this.attributes[name] = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  contains(other: FakeElement | null): boolean {
    for (let node = other; node; node = node.parentNode) {
      if (node === this) return true;
    }
    return false;
  }
  getBoundingClientRect() {
    return this.rect;
  }
  addEventListener(type: string, listener: () => void) {
    (this.listeners[type] ??= []).push(listener);
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners[type] = (this.listeners[type] ?? []).filter(
      (other) => other !== listener
    );
  }
  compareDocumentPosition(other: FakeElement) {
    const siblings = this.parentNode?.children ?? [];
    return siblings.indexOf(other) > siblings.indexOf(this) ? 4 : 2;
  }
  getContext() {
    return {
      fillStyle: '',
      createImageData: (width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
        width,
        height,
      }),
      putImageData() {},
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      clearRect() {},
      fillRect() {},
    };
  }
  toDataURL() {
    return `data:image/png;base64,${this.width}x${this.height}`;
  }
}

const page = globalThis as unknown as {
  document?: unknown;
  devicePixelRatio?: number;
  MutationObserver?: unknown;
  ResizeObserver?: unknown;
  getComputedStyle?: unknown;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  requestAnimationFrame: (callback: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  IntersectionObserver?: unknown;
};

/** Every image the group made, to ask the page whether it shows `data:` images. */
let images: FakeElement[] = [];

/** What the group asked to hear of changes to the page with. */
let observers: Array<(records?: unknown[]) => void> = [];

/** Tells the group the page was written to, as a MutationObserver would. */
const mutate = (records?: unknown[]) => {
  for (const callback of [...observers]) callback(records);
};

/** What the group watches for writes. */
let observed: FakeElement[] = [];

/** What the group asked to hear of changes of size with. */
let resizers: Array<() => void> = [];

/** What the group watches for a change of size. */
let sizedTargets: FakeElement[] = [];

/** Tells the group something changed size, as a ResizeObserver would. */
const resize = () => {
  for (const callback of [...resizers]) callback();
};

/** What the group listens to on the window. */
let windowListeners: Record<string, Array<() => void>> = {};

let body: FakeElement;
let container: FakeElement;
let frames: Array<{ id: number; callback: () => void }> = [];
let lastFrameId = 0;

/** What the group set to watch where a piece is while it sleeps. */
let sentries: Array<{
  callback: () => void;
  options: { root: FakeElement; rootMargin: string };
  target: FakeElement | null;
  live: boolean;
}> = [];

/** Lets the group's queued work run. */
const settle = () => Promise.resolve().then(() => Promise.resolve());

/** Turns the frame loop `count` times. */
function frame(count = 1) {
  for (let i = 0; i < count; i++) {
    const due = frames;
    frames = [];
    for (const { callback } of due) callback();
  }
}

/** Every lens filter in the page. */
function filters(): FakeElement[] {
  return body.children
    .filter((child) => child.name === 'svg')
    .flatMap((svg) => svg.children);
}

function piece(
  left: number,
  size = 52,
  look = CLEAR,
  tint: GlassTint | null = null
): { element: FakeElement; token: object; info: GlassPieceInfo } {
  const element = new FakeElement();
  element.rect = { left, top: 0, width: size, height: size };
  container.appendChild(element);
  const half = size / 2;
  return {
    element,
    token: {},
    info: {
      element: element as never,
      shape: { width: size, height: size, radii: [half, half, half, half] },
      look,
      tint,
    },
  };
}

const originalFrame = page.requestAnimationFrame;
const originalCancel = page.cancelAnimationFrame;

beforeEach(() => {
  jest.resetModules();
  Group = require('../glassGroup.web').GlassGroup;
  jest.useFakeTimers();
  frames = [];
  body = new FakeElement('body');
  container = new FakeElement();
  container.rect = { left: 0, top: 0, width: 400, height: 52 };
  body.appendChild(container);
  images = [];
  page.document = {
    body,
    createElement: (name: string) => {
      const element = new FakeElement(name);
      if (name === 'img') images.push(element);
      return element;
    },
    createElementNS: (_namespace: string, name: string) =>
      new FakeElement(name),
    getElementById: () => null,
  };
  page.devicePixelRatio = 2;
  page.requestAnimationFrame = (callback) => {
    frames.push({ id: ++lastFrameId, callback });
    return lastFrameId;
  };
  page.cancelAnimationFrame = (id) => {
    frames = frames.filter((entry) => entry.id !== id);
  };
  sentries = [];
  observers = [];
  observed = [];
  page.MutationObserver = class {
    constructor(private readonly callback: (records?: unknown[]) => void) {}
    observe(target: FakeElement) {
      observed.push(target);
      if (!observers.includes(this.callback)) observers.push(this.callback);
    }
    disconnect() {
      observers = observers.filter((other) => other !== this.callback);
    }
  };
  resizers = [];
  sizedTargets = [];
  page.ResizeObserver = class {
    constructor(private readonly callback: () => void) {}
    observe(target: FakeElement) {
      sizedTargets.push(target);
      if (!resizers.includes(this.callback)) resizers.push(this.callback);
    }
    disconnect() {
      resizers = resizers.filter((other) => other !== this.callback);
    }
  };
  windowListeners = {};
  page.addEventListener = (type, listener) => {
    (windowListeners[type] ??= []).push(listener);
  };
  page.removeEventListener = (type, listener) => {
    windowListeners[type] = (windowListeners[type] ?? []).filter(
      (other) => other !== listener
    );
  };
});

afterEach(() => {
  jest.useRealTimers();
  delete page.document;
  delete page.devicePixelRatio;
  delete page.MutationObserver;
  delete page.ResizeObserver;
  delete page.addEventListener;
  delete page.removeEventListener;
  delete page.IntersectionObserver;
  page.cancelAnimationFrame = originalCancel;
  delete page.getComputedStyle;
  page.requestAnimationFrame = originalFrame;
});

function mount(spacing: number, route: 'backdrop' | 'mirror' = 'backdrop') {
  const group = new Group(route);
  group.setSpacing(spacing);
  const detach = group.attach(container as never);
  const changes = jest.fn();
  group.subscribe(changes);
  return { group, detach, changes };
}

describe('GlassGroup', () => {
  it('draws two pieces closer than the spacing as one shape, next to the first', async () => {
    const { group, changes } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    expect(group.isMerged(a.token)).toBe(false);
    await settle();

    expect(group.isMerged(a.token)).toBe(true);
    expect(group.isMerged(b.token)).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
    expect(group.clusterOf(b.token)).toBeNull();
    const cluster = group.clusterOf(a.token)!;
    expect(cluster.look).toBe(CLEAR);
    // Both pieces and the room a fillet can take.
    expect(cluster.layer).toEqual({ x: 0, y: 0, width: 112, height: 52 });
    // The backdrop layer is wider by what the blur of the glass needs.
    expect(cluster.blur).toBe(1.2);
    expect(cluster.backdrop).toEqual({
      x: -3,
      y: -3,
      width: 118,
      height: 58,
    });
    // Clear glass casts no shadow: its hairline needs room around it, and the
    // light image its margin, and no more.
    expect(cluster.around.width).toBeGreaterThan(cluster.layer.width);
    expect(cluster.around.width).toBeLessThan(cluster.layer.width + 20);
    expect(cluster.mask).toMatch(/^url\(data:image\/png/);
    // Two pixels per px on this screen.
    // The light image goes a margin past the layer, where the shadow's two
    // parts fade into each other.
    expect(cluster.lit).toEqual({ x: -8, y: -8, width: 128, height: 68 });
    expect(cluster.light.width).toBe(256);
    expect(filters().map((filter) => filter.id)).toEqual([cluster.filterId]);
  });

  it('gives the backdrop layer no room for a blur on the mirror route', async () => {
    const { group } = mount(24, 'mirror');
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();

    const cluster = group.clusterOf(a.token)!;
    expect(cluster.backdrop).toEqual(cluster.layer);
    expect(cluster.layer).toEqual({ x: 0, y: 0, width: 112, height: 52 });
  });

  it('draws pieces further apart than the spacing each as its own shape', async () => {
    const { group, changes } = mount(24);
    const a = piece(0);
    const b = piece(80);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame(3);

    // The group draws both, so neither changes hands when they come close.
    expect(group.isMerged(a.token)).toBe(true);
    expect(group.isMerged(b.token)).toBe(true);
    expect(changes).toHaveBeenCalledTimes(1);
    const one = group.clusterOf(a.token)!;
    const two = group.clusterOf(b.token)!;
    expect(one.layer).toEqual({ x: 0, y: 0, width: 52, height: 52 });
    expect(two.layer).toEqual({ x: 80, y: 0, width: 52, height: 52 });
    // Two of the same shape share their images and one filter.
    expect(two.light).toBe(one.light);
    expect(two.filterId).toBe(one.filterId);
    expect(filters()).toHaveLength(1);
  });

  it('draws nothing while the container has no spacing', async () => {
    const { group, changes } = mount(0);
    const a = piece(0);
    const b = piece(40);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame(3);

    expect(group.isMerged(a.token)).toBe(false);
    expect(group.clusterOf(a.token)).toBeNull();
    expect(changes).not.toHaveBeenCalled();
    expect(filters()).toHaveLength(0);
    expect(frames).toHaveLength(0);
  });

  it('follows a piece that moves, and keeps one filter in the page', async () => {
    const { group, changes } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const first = group.clusterOf(a.token)!;

    b.element.rect = { ...b.element.rect, left: 56 };
    frame();
    const second = group.clusterOf(a.token)!;
    expect(second).not.toBe(first);
    expect(second.layer.width).toBe(108);
    expect(changes).toHaveBeenCalledTimes(2);
    // The old filter stays until the frame after, so the layers never point at nothing.
    expect(filters()).toHaveLength(2);
    frame();
    expect(filters().map((filter) => filter.id)).toEqual([second.filterId]);

    // Nothing moved: nothing is drawn again.
    frame(5);
    expect(group.clusterOf(a.token)).toBe(second);
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('draws the pieces each as its own shape when they move apart', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    expect(group.clusterOf(b.token)).toBeNull();

    b.element.rect = { ...b.element.rect, left: 90 };
    frame();
    expect(group.isMerged(a.token)).toBe(true);
    expect(group.isMerged(b.token)).toBe(true);
    expect(group.clusterOf(a.token)!.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.layer).toEqual({
      x: 90,
      y: 0,
      width: 52,
      height: 52,
    });
    frame();
    expect(filters()).toHaveLength(1);
  });

  it('keeps the images and the filter of a shape that only moves', async () => {
    const { group, changes } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const first = group.clusterOf(a.token)!;

    a.element.rect = { ...a.element.rect, left: 7 };
    b.element.rect = { ...b.element.rect, left: 67 };
    frame();
    const second = group.clusterOf(a.token)!;
    expect(second).not.toBe(first);
    expect(second.layer).toEqual({ ...first.layer, x: 7 });
    expect(second.around.x).toBe(first.around.x + 7);
    expect(second.light).toBe(first.light);
    expect(second.shadow).toBe(first.shadow);
    expect(second.mask).toBe(first.mask);
    expect(second.filterId).toBe(first.filterId);
    expect(changes).toHaveBeenCalledTimes(2);
    frame(2);
    expect(filters().map((filter) => filter.id)).toEqual([first.filterId]);
  });

  it('follows a write to the page in the same frame', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const first = group.clusterOf(a.token)!;

    b.element.rect = { ...b.element.rect, left: 56 };
    mutate();
    // No turn of the frame loop was needed.
    const second = group.clusterOf(a.token)!;
    expect(second).not.toBe(first);
    expect(second.layer.width).toBe(108);
  });

  it('leaves alone what a mirror writes into its own copy', async () => {
    const { group, changes } = mount(24, 'mirror');
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const first = group.clusterOf(a.token)!;
    changes.mockClear();
    const reads = jest.spyOn(a.element, 'getBoundingClientRect');

    // The copy a glass keeps of the page, and a node of text inside it.
    const stage = new FakeElement();
    stage.setAttribute('data-rnblur-mirror', '');
    a.element.appendChild(stage);
    const copied = stage.appendChild(new FakeElement());
    const text = { nodeType: 3, parentNode: copied };
    b.element.rect = { ...b.element.rect, left: 56 };
    mutate([
      { type: 'attributes', target: copied },
      { type: 'childList', target: stage },
      { type: 'characterData', target: text },
    ]);
    // Nothing was measured: the pieces were not looked at.
    expect(reads).not.toHaveBeenCalled();
    expect(group.clusterOf(a.token)).toBe(first);
    expect(changes).not.toHaveBeenCalled();

    // One write outside the copy among them is followed as before.
    mutate([
      { type: 'attributes', target: copied },
      { type: 'attributes', target: b.element },
    ]);
    expect(group.clusterOf(a.token)!.layer.width).toBe(108);
    reads.mockRestore();
  });

  it('gives the layers the opacity of the pieces, and keeps apart pieces that differ in it', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    const opacity = new Map<FakeElement, string>([[a.element, '0.5']]);
    page.getComputedStyle = (node: FakeElement) => ({
      opacity: opacity.get(node) ?? '1',
      zIndex: '0',
    });
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // They are close enough to merge, and one of them is fading.
    const faded = group.clusterOf(a.token)!;
    expect(faded.opacity).toBe(0.5);
    expect(faded.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.opacity).toBe(1);

    // A fade that goes on redraws nothing: the same images, another opacity.
    opacity.set(a.element, '0.25');
    mutate();
    const fainter = group.clusterOf(a.token)!;
    expect(fainter.opacity).toBe(0.25);
    expect(fainter.light).toBe(faded.light);
    expect(fainter.filterId).toBe(faded.filterId);

    // Once both are as see-through as each other they are one shape again.
    opacity.set(b.element, '0.25');
    mutate();
    const both = group.clusterOf(a.token)!;
    expect(both.opacity).toBe(0.25);
    expect(both.layer.width).toBe(112);
    expect(group.clusterOf(b.token)).toBeNull();
  });

  it('gives the layers the lowest z-index of the pieces', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    const zIndex = new Map<FakeElement, string>([
      [a.element, '5'],
      [b.element, '2'],
    ]);
    page.getComputedStyle = (node: FakeElement) => ({
      opacity: '1',
      zIndex: zIndex.get(node) ?? 'auto',
    });
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // Under both pieces, and over whatever both are raised over.
    const first = group.clusterOf(a.token)!;
    expect(first.zIndex).toBe(2);

    zIndex.set(b.element, '7');
    mutate();
    const raised = group.clusterOf(a.token)!;
    expect(raised.zIndex).toBe(5);
    expect(raised.light).toBe(first.light);

    // Pieces that are not stacked leave their layers as they are.
    zIndex.clear();
    mutate();
    expect(group.clusterOf(a.token)!.zIndex).toBeNull();
  });

  it('keeps the glass of two portals apart, and watches the size of each', async () => {
    const { group } = mount(24);
    // Two pieces drawn outside the container, each through a portal of its
    // own, and close enough on the page to merge.
    const portals = [new FakeElement(), new FakeElement()];
    const pieces = portals.map((portal, index) => {
      body.appendChild(portal);
      const made = piece(index * 60);
      container.removeChild(made.element);
      portal.appendChild(made.element);
      return made;
    });
    for (const made of pieces) group.add(made.token, made.info);
    await settle();
    // Each is a shape of its own, drawn next to its own piece.
    for (const made of pieces) {
      expect(group.clusterOf(made.token)!.layer.width).toBe(52);
    }
    expect(sizedTargets).toEqual(expect.arrayContaining(portals));

    // In one portal they merge as they do in the container.
    const second = pieces[1]!;
    portals[1]!.removeChild(second.element);
    portals[0]!.appendChild(second.element);
    mutate();
    expect(group.clusterOf(pieces[0]!.token)!.layer.width).toBe(112);
    expect(group.clusterOf(second.token)).toBeNull();
  });

  it('sees a view that a resize of the window fixes in it', async () => {
    const { group } = mount(24);
    const a = piece(0);
    let position = 'relative';
    page.getComputedStyle = () => ({ position });
    group.add(a.token, a.info);
    await settle();
    expect(group.clusterOf(a.token)!.fixed).toBe(false);
    frame(40);

    // A media query now fixes the view. Nothing is written to the page and
    // the view keeps its size.
    position = 'fixed';
    windowListeners.resize![0]!();
    frame();
    expect(group.clusterOf(a.token)!.fixed).toBe(true);
  });

  it('sees a view that a new size of its own fixes in the window', async () => {
    const { group } = mount(24);
    const a = piece(0);
    let position = 'relative';
    page.getComputedStyle = () => ({ position });
    group.add(a.token, a.info);
    await settle();
    expect(group.clusterOf(a.token)!.fixed).toBe(false);
    // A container query now fixes the view: no write, only a size.
    position = 'fixed';
    resize();
    expect(group.clusterOf(a.token)!.fixed).toBe(true);
  });

  it('leaves a view that something above it turns to draw its own glass', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(200);
    const holder = new FakeElement();
    container.removeChild(a.element);
    container.appendChild(holder);
    holder.appendChild(a.element);
    let transform = 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 0, 0)';
    page.getComputedStyle = (node: FakeElement) => ({
      transform: node === holder ? transform : 'none',
    });
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    expect(group.isMerged(a.token)).toBe(false);
    expect(group.isMerged(b.token)).toBe(true);
    // Upright again.
    transform = 'none';
    mutate();
    expect(group.isMerged(a.token)).toBe(true);

    // An animation turns the holder and ends: no write to the page, only
    // the events of the animation.
    transform = 'matrix(0, 1, -1, 0, 0, 0)';
    container.listeners.animationstart![0]!();
    // The write above was measured as it came: the loop's next turn has
    // nothing left to do for it, and the one after reads the page again.
    frame(2);
    expect(group.isMerged(a.token)).toBe(false);
    transform = 'none';
    container.listeners.animationend![0]!();
    frame(2);
    expect(group.isMerged(a.token)).toBe(true);
  });

  it('lets the views draw their own glass where the mask of a shape cannot be made', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    // A browser gives `data:,` for a canvas past the size it can hold: here
    // for the mask, which is larger than the lens map.
    const real = FakeElement.prototype.toDataURL;
    FakeElement.prototype.toDataURL = function (this: FakeElement) {
      return this.width > 150 ? 'data:,' : real.call(this);
    };
    try {
      group.add(a.token, a.info);
      group.add(b.token, b.info);
      await settle();
      expect(group.isMerged(a.token)).toBe(false);
      expect(group.isMerged(b.token)).toBe(false);
      expect(group.clusterOf(a.token)).toBeNull();
      // And the filter made for the shape is not left in the page.
      expect(filters()).toHaveLength(0);
    } finally {
      FakeElement.prototype.toDataURL = real;
    }
  });

  it('leaves no filter in the page when drawing a shape throws', async () => {
    const { group, detach } = mount(24);
    const a = piece(0);
    const b = piece(60);
    const real = FakeElement.prototype.toDataURL;
    FakeElement.prototype.toDataURL = function (this: FakeElement) {
      if (this.width > 150) throw new Error('out of memory');
      return real.call(this);
    };
    const complaints = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    try {
      group.add(a.token, a.info);
      group.add(b.token, b.info);
      await settle();
      expect(group.isMerged(a.token)).toBe(false);
      detach();
      jest.advanceTimersByTime(2000);
      expect(filters()).toHaveLength(0);
    } finally {
      FakeElement.prototype.toDataURL = real;
      complaints.mockRestore();
    }
  });

  it('releases the shapes of a pass that a later shape breaks', async () => {
    const { group, detach } = mount(24);
    // Two shapes far apart: a small one, then one whose mask cannot be made.
    const a = piece(0);
    const b = piece(200, 120);
    const real = FakeElement.prototype.toDataURL;
    FakeElement.prototype.toDataURL = function (this: FakeElement) {
      if (this.width > 150) throw new Error('out of memory');
      return real.call(this);
    };
    const complaints = jest
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    try {
      group.add(a.token, a.info);
      group.add(b.token, b.info);
      await settle();
      expect(group.isMerged(a.token)).toBe(false);
      detach();
      jest.advanceTimersByTime(2000);
      // Neither the first shape's filter nor the second's stays in the page.
      expect(filters()).toHaveLength(0);
    } finally {
      FakeElement.prototype.toDataURL = real;
      complaints.mockRestore();
    }
  });

  it('leaves a view that is turned to draw its own glass', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(200);
    const transforms = new Map<FakeElement, string>([
      // Turned by 45 degrees.
      [a.element, 'matrix(0.7071, 0.7071, -0.7071, 0.7071, 0, 0)'],
      // Scaled and moved only.
      [b.element, 'matrix(1.2, 0, 0, 1.2, 10, 4)'],
    ]);
    page.getComputedStyle = (node: FakeElement) => ({
      transform: transforms.get(node) ?? 'none',
    });
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // The group draws upright boxes, which a turned view is not.
    expect(group.isMerged(a.token)).toBe(false);
    expect(group.clusterOf(a.token)).toBeNull();
    expect(group.isMerged(b.token)).toBe(true);

    // Upright again, also as a flat 3D matrix: the group draws it.
    transforms.set(
      a.element,
      'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)'
    );
    mutate();
    expect(group.isMerged(a.token)).toBe(true);
    // Turned out of the page: not the group's again.
    transforms.set(
      a.element,
      'matrix3d(0.5, 0, -0.866, 0, 0, 1, 0, 0, 0.866, 0, 0.5, 0, 0, 0, 0, 1)'
    );
    mutate();
    expect(group.isMerged(a.token)).toBe(false);
  });

  it('hands the layers to the next piece when the first one leaves', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(56);
    const c = piece(112);
    const leave = group.add(a.token, a.info);
    group.add(b.token, b.info);
    group.add(c.token, c.info);
    await settle();
    expect(group.clusterOf(a.token)).not.toBeNull();

    leave();
    await settle();
    expect(group.isMerged(a.token)).toBe(false);
    expect(group.clusterOf(a.token)).toBeNull();
    expect(group.clusterOf(b.token)).not.toBeNull();
    expect(group.isMerged(c.token)).toBe(true);
    frame();
    expect(filters()).toHaveLength(1);
  });

  it('does not merge glass of two types', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(56, 52, REGULAR);
    const c = piece(112);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    group.add(c.token, c.info);
    await settle();
    // Each is drawn as a shape of its own, with its own look.
    expect(group.clusterOf(a.token)!.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.look).toBe(REGULAR);
    expect(group.clusterOf(c.token)!.layer.width).toBe(52);
  });

  it('gives frosted glass room for its frost, and the blur of thin glass', async () => {
    const { group } = mount(24);
    const a = piece(0, 52, REGULAR);
    const b = piece(60, 52, REGULAR);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const cluster = group.clusterOf(a.token)!;
    const reach = frostReach(REGULAR.frost);
    expect(reach).toBeGreaterThan(20);
    expect(cluster.backdrop.x).toBe(-reach);
    expect(cluster.backdrop.width).toBe(112 + 2 * reach);
    // 52 px pieces are thin glass.
    expect(cluster.blur).toBe(REGULAR.blur.thin);
    // Thin regular glass casts a small, soft shadow.
    expect(cluster.around.width).toBeGreaterThan(cluster.layer.width + 20);
    expect(cluster.around.width).toBeLessThan(cluster.layer.width + 40);
    const [filter] = filters();
    expect(filter!.children.map((child) => child.name).slice(0, 4)).toEqual([
      'feImage',
      'feDisplacementMap',
      'feGaussianBlur',
      'feComposite',
    ]);
  });

  it('draws the frost on the mirror route too, with the room it needs', async () => {
    const { group } = mount(24, 'mirror');
    const a = piece(0, 52, REGULAR);
    const b = piece(60, 52, REGULAR);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const cluster = group.clusterOf(a.token)!;
    // The frost takes in what lies around the glass: twice its sigma.
    const room = Math.ceil(2 * REGULAR.frost.sigma);
    expect(cluster.layer.x - cluster.backdrop.x).toBeGreaterThanOrEqual(room);
    expect(cluster.backdrop.width).toBeGreaterThanOrEqual(
      cluster.layer.width + 2 * room
    );
    const [filter] = filters();
    const names = filter!.children.map((child) => child.name);
    expect(names.slice(0, 4)).toEqual([
      'feImage',
      'feDisplacementMap',
      'feGaussianBlur',
      'feComposite',
    ]);
  });

  it('gives clear glass no room on the mirror route', async () => {
    const { group } = mount(24, 'mirror');
    const a = piece(0, 52, CLEAR);
    const b = piece(60, 52, CLEAR);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const cluster = group.clusterOf(a.token)!;
    expect(cluster.backdrop).toEqual(cluster.layer);
  });

  it('gives thick glass the wider shadow and the blur of thick glass', async () => {
    const { group } = mount(24);
    const a = piece(0, 200, REGULAR);
    const b = piece(210, 200, REGULAR);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const cluster = group.clusterOf(a.token)!;
    expect(cluster.blur).toBe(REGULAR.blur.thick);
    expect(cluster.around.width).toBeGreaterThan(cluster.layer.width + 80);
  });

  it('draws one tint on every piece through the lens filter', async () => {
    const { group } = mount(24);
    const blue = tintOf([0, 0.5, 1]);
    const a = piece(0, 52, CLEAR, blue);
    const b = piece(60, 52, CLEAR, tintOf([0, 0.5, 1]));
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // The layer can draw the shared tint flat where it shows no filtered copy.
    expect(group.clusterOf(a.token)!.tint).toBe(blue);
    const [tinted] = filters();
    const values = tinted!.children.at(-1)!.attributes.values!;
    // A tint at full strength leaves nothing of the red behind the glass.
    expect(values.split(' ').slice(0, 5).map(Number)[4]).toBe(0);

    // Without a tint the filter only has the glass's own colour.
    const c = piece(200);
    const d = piece(260);
    group.add(c.token, c.info);
    group.add(d.token, d.info);
    await settle();
    const plain = filters().find((filter) => filter !== tinted)!;
    expect(plain.children.at(-1)!.attributes.values).not.toBe(values);
    expect(plain.id).not.toBe(tinted!.id);
  });

  it('draws different tints as flat colours and keeps them out of the filter', async () => {
    const { group } = mount(24);
    const a = piece(0, 52, CLEAR, tintOf([1, 0, 0]));
    const b = piece(60, 52, CLEAR, tintOf([0, 0, 1]));
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const mixed = filters()[0]!.children.at(-1)!.attributes.values;

    const c = piece(200);
    const d = piece(260);
    group.add(c.token, c.info);
    group.add(d.token, d.info);
    await settle();
    const plain = filters()[1]!.children.at(-1)!.attributes.values;
    expect(mixed).toBe(plain);
    // The canvas over the first shape holds red on the left and blue on the right.
    const light = group.clusterOf(a.token)!.light;
    const at = (x: number) => [
      ...light.data.slice(
        (52 * light.width + x) * 4,
        (52 * light.width + x) * 4 + 3
      ),
    ];
    expect(at(52)).toEqual([255, 0, 0]);
    expect(at(172)).toEqual([0, 0, 255]);
  });

  it('merges again when the spacing grows', async () => {
    const { group } = mount(0);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    expect(group.isMerged(a.token)).toBe(false);

    group.setSpacing(24);
    await settle();
    expect(group.isMerged(a.token)).toBe(true);
  });

  it('skips a piece that is not on the page', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    container.removeChild(b.element);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    expect(group.isMerged(b.token)).toBe(false);
    expect(group.clusterOf(a.token)!.layer.width).toBe(52);
  });

  it('draws a large shape more coarsely while it moves, then in full', async () => {
    const { group } = mount(24);
    const a = piece(0, 300);
    const b = piece(310, 300);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // Drawn at rest: two pixels per px.
    const rest = group.clusterOf(a.token)!;
    expect(rest.light.width).toBe(rest.lit.width * 2);

    b.element.rect = { ...b.element.rect, left: 306 };
    frame();
    const moving = group.clusterOf(a.token)!;
    // Softer while it changes: three image pixels for 4 px.
    expect(moving.light.width).toBe(Math.round(moving.lit.width * 0.75));

    frame(3);
    const stopped = group.clusterOf(a.token)!;
    expect(stopped).not.toBe(moving);
    expect(stopped.layer).toEqual(moving.layer);
    expect(stopped.light.width).toBe(stopped.lit.width * 2);
  });

  it('keeps a changing shape of any size within its budget', async () => {
    container.rect = { left: 0, top: 0, width: 2000, height: 900 };
    const { group } = mount(24);
    const a = piece(0, 900);
    const b = piece(912, 900);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // At rest an image has at least one pixel per px.
    const rest = group.clusterOf(a.token)!;
    expect(rest.light.width).toBe(rest.lit.width);

    b.element.rect = { ...b.element.rect, left: 908 };
    frame();
    const moving = group.clusterOf(a.token)!;
    expect(moving).not.toBe(rest);
    // 1.6 million px of glass, drawn with about a tenth of that.
    expect(moving.light.width * moving.light.height).toBeLessThan(160_000);
    expect(moving.shadow.width * moving.shadow.height).toBeLessThan(70_000);
    // Its boxes are still whole px.
    for (const box of [moving.layer, moving.lit, moving.around]) {
      expect(Number.isInteger(box.x) && Number.isInteger(box.width)).toBe(true);
    }
    expect(moving.light.width).toBe(Math.round(moving.lit.width * 0.25));

    frame(3);
    const stopped = group.clusterOf(a.token)!;
    expect(stopped.light.width).toBe(stopped.lit.width);
  });

  it('draws less often when drawing in a hurry keeps taking too long', async () => {
    let clock = 1000;
    const time = jest.spyOn(performance, 'now').mockImplementation(() => clock);
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // From now on every look at the first piece takes 20 ms.
    const rect = a.element.rect;
    a.element.getBoundingClientRect = () => {
      clock += 20;
      return rect;
    };
    const widthAfterMoveTo = (left: number) => {
      b.element.rect = { ...b.element.rect, left };
      clock += 1;
      frame();
      return group.clusterOf(a.token)!.layer.width;
    };
    // A slow drawing or two is let pass: the glass stays with its views.
    expect(widthAfterMoveTo(59)).toBe(111);
    expect(widthAfterMoveTo(58)).toBe(110);
    expect(widthAfterMoveTo(57)).toBe(109);
    // After three in a row the group waits, and stays awake.
    expect(widthAfterMoveTo(56)).toBe(109);
    expect(frames).toHaveLength(1);
    // As long again as the drawing took, and it draws where they are now.
    clock += 60;
    expect(widthAfterMoveTo(55)).toBe(107);
    time.mockRestore();
  });

  it('drops every shape and filter when the container goes', async () => {
    const { group, detach, changes } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    expect(filters()).toHaveLength(1);

    detach();
    expect(group.isMerged(a.token)).toBe(false);
    expect(group.clusterOf(a.token)).toBeNull();
    expect(changes).toHaveBeenCalledTimes(2);
    expect(filters()).toHaveLength(0);
  });

  it('stops asking for frames once the pieces have been still, with no timer left', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const measured = jest.spyOn(a.element, 'getBoundingClientRect');
    frame(40);
    expect(frames).toHaveLength(0);
    // Nothing looks again by itself: no timer, no frame, no measuring.
    expect(jest.getTimerCount()).toBe(0);
    const before = measured.mock.calls.length;
    jest.advanceTimersByTime(10_000);
    expect(frames).toHaveLength(0);
    expect(measured.mock.calls.length).toBe(before);
  });

  it('measures once a frame while the page writes styles on every frame', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame(2);
    const measured = jest.spyOn(b.element, 'getBoundingClientRect');
    for (let step = 1; step <= 5; step++) {
      // The page's own animation step, then the group's turn of the frame.
      b.element.rect = { ...b.element.rect, left: 60 - step };
      mutate();
      frame();
    }
    expect(group.clusterOf(a.token)!.layer.width).toBe(107);
    expect(measured).toHaveBeenCalledTimes(5);
    // With the writes over, the turns of the frame loop measure again.
    frame();
    expect(measured).toHaveBeenCalledTimes(6);
  });

  it('wakes for a write to the page, a change of size, an event and a scroll', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const asleep = () => {
      frame(40);
      expect(frames).toHaveLength(0);
    };
    asleep();

    // A change of size is drawn at once, as a write to the page is.
    b.element.rect = { ...b.element.rect, left: 58 };
    resize();
    expect(group.clusterOf(a.token)!.layer.width).toBe(110);
    expect(frames).toHaveLength(1);
    asleep();

    // A transition that starts under the container.
    expect(container.listeners.transitionrun).toHaveLength(1);
    container.listeners.transitionrun![0]!();
    expect(frames).toHaveLength(1);
    b.element.rect = { ...b.element.rect, left: 56 };
    frame();
    expect(group.clusterOf(a.token)!.layer.width).toBe(108);
    asleep();

    // A scroll does not wake a group whose pieces all scroll with the page.
    expect(windowListeners.scroll).toHaveLength(1);
    windowListeners.scroll![0]!();
    expect(frames).toHaveLength(0);
    // A resize of the window does, for one frame.
    windowListeners.resize![0]!();
    expect(frames).toHaveLength(1);
    asleep();

    // With a sticky piece a scroll wakes it for one frame, in which it measures.
    page.getComputedStyle = (node: FakeElement) => ({
      position: node === b.element ? 'sticky' : 'static',
    });
    b.element.rect = { ...b.element.rect, left: 54 };
    mutate();
    expect(group.clusterOf(a.token)!.layer.width).toBe(106);
    asleep();
    b.element.rect = { ...b.element.rect, left: 52 };
    windowListeners.scroll![0]!();
    expect(frames).toHaveLength(1);
    frame();
    expect(group.clusterOf(a.token)!.layer.width).toBe(104);
    asleep();
    // Nothing had moved: one frame and back to sleep.
    windowListeners.scroll![0]!();
    frame();
    expect(frames).toHaveLength(0);
  });

  it('lets the turn of the frame loop measure a write that comes before it', async () => {
    const timeline = { currentTime: 100 };
    (page.document as { timeline?: unknown }).timeline = timeline;
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame();
    const measured = jest.spyOn(b.element, 'getBoundingClientRect');
    const loop = () => frames.map((entry) => entry.id);

    // The page writes after the loop's turn of this frame: followed at once,
    // and the loop's next turn is put behind the page's own frame callback.
    const pages = jest.fn();
    page.requestAnimationFrame(pages);
    const before = loop();
    b.element.rect = { ...b.element.rect, left: 58 };
    mutate();
    expect(group.clusterOf(a.token)!.layer.width).toBe(110);
    expect(measured).toHaveBeenCalledTimes(1);
    expect(loop()).toHaveLength(2);
    expect(loop()[0]).toBe(before[1]);

    // The next frame: three writes from three callbacks of the page, all
    // before the loop's turn. Nothing is measured until the turn, once.
    timeline.currentTime = 116;
    for (const left of [57, 56, 55]) {
      b.element.rect = { ...b.element.rect, left };
      mutate();
    }
    expect(measured).toHaveBeenCalledTimes(1);
    expect(group.clusterOf(a.token)!.layer.width).toBe(110);
    frame();
    expect(measured).toHaveBeenCalledTimes(2);
    expect(group.clusterOf(a.token)!.layer.width).toBe(107);
  });

  it('follows every write at once on the mirror route, where a new mirror must not start late', async () => {
    const timeline = { currentTime: 100 };
    (page.document as { timeline?: unknown }).timeline = timeline;
    const { group } = mount(24, 'mirror');
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame();
    const turns = frames.map((entry) => entry.id);
    // A new frame, and a write before the loop's turn of it.
    timeline.currentTime = 116;
    b.element.rect = { ...b.element.rect, left: 58 };
    mutate();
    expect(group.clusterOf(a.token)!.layer.width).toBe(110);
    // And the loop keeps its place among the frame callbacks.
    expect(frames.map((entry) => entry.id)).toEqual(turns);
  });

  it('watches where the pieces are while it sleeps, and wakes when one moves', async () => {
    page.IntersectionObserver = class {
      private readonly entry: (typeof sentries)[number];
      constructor(callback: () => void, options: never) {
        this.entry = { callback, options, target: null, live: true };
        sentries.push(this.entry);
      }
      observe(target: FakeElement) {
        this.entry.target = target;
      }
      disconnect() {
        this.entry.live = false;
      }
    };
    container.rect = { left: 10, top: 20, width: 400, height: 52 };
    const { group } = mount(24);
    const a = piece(10);
    const b = piece(70);
    for (const item of [a, b]) {
      item.element.rect = { ...item.element.rect, top: 20 };
    }
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // Awake: nothing is watched this way.
    expect(sentries).toHaveLength(0);
    frame(40);
    expect(frames).toHaveLength(0);
    // Asleep: one watch for each piece, cut to where the piece is in the container.
    expect(sentries.map((sentry) => sentry.target)).toEqual([
      a.element,
      b.element,
    ]);
    expect(sentries[1]!.options.root).toBe(container);
    expect(sentries[1]!.options.rootMargin).toBe('0px -288px 0px -60px');
    // Each reports once when it starts, which wakes nothing.
    for (const sentry of sentries) sentry.callback();
    expect(frames).toHaveLength(0);

    // An animation started from script moves a piece: no write, no event.
    b.element.rect = { ...b.element.rect, left: 66 };
    sentries[1]!.callback();
    expect(frames).toHaveLength(1);
    frame();
    expect(group.clusterOf(a.token)!.layer.width).toBe(108);
    // What was drawn moved the pieces' boxes: the old watches are let go.
    expect(sentries.every((sentry) => !sentry.live)).toBe(true);
    frame(40);
    expect(sentries.filter((sentry) => sentry.live)).toHaveLength(2);
  });

  it('stays awake while an animation runs on something a piece is in', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    let running = true;
    container.getAnimations = () => [
      // One inside a piece cannot move it, one on the container can.
      { playState: 'running', effect: { target: new FakeElement() } },
      {
        playState: running ? 'running' : 'finished',
        effect: { target: container },
      },
    ];
    frame(100);
    expect(frames).toHaveLength(1);
    running = false;
    frame(40);
    expect(frames).toHaveLength(0);
  });

  it('gives fixed pieces fixed layers, placed in the window', async () => {
    page.getComputedStyle = (node: FakeElement) => ({
      position: node.fixed ? 'fixed' : 'static',
    });
    container.rect = { left: 0, top: -300, width: 400, height: 2000 };
    const { group } = mount(24);
    const a = piece(40);
    const b = piece(100);
    for (const item of [a, b]) {
      item.element.fixed = true;
      item.element.rect = { ...item.element.rect, top: 100 };
    }
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    const cluster = group.clusterOf(a.token)!;
    expect(cluster.fixed).toBe(true);
    // Where the pieces are in the window, whatever the page has scrolled to.
    expect(cluster.layer).toEqual({ x: 40, y: 100, width: 112, height: 52 });

    // The page scrolls on: the pieces stay, and so do the layers.
    container.rect = { ...container.rect, top: -700 };
    windowListeners.scroll![0]!();
    frame();
    expect(group.clusterOf(a.token)).toBe(cluster);
  });

  it('does not merge a fixed piece with one that scrolls', async () => {
    page.getComputedStyle = (node: FakeElement) => ({
      position: node.fixed ? 'fixed' : 'static',
    });
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    a.element.fixed = true;
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    expect(group.clusterOf(a.token)!.layer.width).toBe(52);
    expect(group.clusterOf(a.token)!.fixed).toBe(true);
    expect(group.clusterOf(b.token)!.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.fixed).toBe(false);
  });

  it('follows a write to the page around a piece that is drawn through a portal', async () => {
    const { group } = mount(24);
    const outside = new FakeElement();
    body.appendChild(outside);
    const a = piece(0);
    const b = piece(60);
    for (const item of [a, b]) {
      container.removeChild(item.element);
      outside.appendChild(item.element);
    }
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame(40);
    expect(group.clusterOf(a.token)!.layer.width).toBe(112);
    // The part of the page the pieces are in is watched too.
    expect(observed).toContain(outside);
    b.element.rect = { ...b.element.rect, left: 56 };
    mutate();
    expect(group.clusterOf(a.token)!.layer.width).toBe(108);
  });

  it('leaves the glass to the views on a page that refuses data: images', async () => {
    const { group, changes } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    // Until the page has answered, the group draws.
    expect(group.isMerged(a.token)).toBe(true);
    expect(images).toHaveLength(1);
    expect(images[0]!.src).toMatch(/^data:image\/png;base64,/);

    // The Content-Security-Policy turned the image down.
    images[0]!.onerror!();
    expect(group.isMerged(a.token)).toBe(false);
    expect(group.isMerged(b.token)).toBe(false);
    expect(group.clusterOf(a.token)).toBeNull();
    expect(changes).toHaveBeenCalledTimes(2);
    frame(2);
    expect(filters()).toHaveLength(0);
    expect(frames).toHaveLength(0);

    // A container that comes later draws nothing either, and asks no more.
    const later = new Group();
    later.setSpacing(24);
    const detach = later.attach(container as never);
    const c = piece(120);
    later.add(c.token, c.info);
    await settle();
    expect(later.isMerged(c.token)).toBe(false);
    expect(images).toHaveLength(1);
    detach();
  });

  it('keeps drawing on a page that shows data: images', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    images[0]!.onload!();
    b.element.rect = { ...b.element.rect, left: 56 };
    frame();
    expect(group.clusterOf(a.token)!.layer.width).toBe(108);
  });

  it('draws a piece that is outside the container, through a portal', async () => {
    // As in a browser: only an element has a style.
    const root = new FakeElement('#document');
    root.nodeType = 9;
    root.appendChild(body);
    page.getComputedStyle = (node: FakeElement) => {
      if (node.nodeType !== 1) throw new TypeError('not of type Element');
      return {};
    };
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    // The pieces are under the body, not under the container.
    container.removeChild(a.element);
    container.removeChild(b.element);
    body.appendChild(a.element);
    body.appendChild(b.element);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame(2);
    expect(group.isMerged(a.token)).toBe(true);
    expect(group.clusterOf(a.token)!.layer.width).toBe(112);
  });

  it('does not let a group that throws stop the others', async () => {
    const { group: broken } = mount(24);
    const a = piece(0);
    const b = piece(60);
    broken.add(a.token, a.info);
    broken.add(b.token, b.info);
    await settle();
    expect(broken.isMerged(a.token)).toBe(true);

    const other = new FakeElement();
    other.rect = { left: 0, top: 100, width: 400, height: 52 };
    body.appendChild(other);
    const sound = new Group();
    sound.setSpacing(24);
    sound.attach(other as never);
    const c = piece(0);
    const d = piece(60);
    container.removeChild(c.element);
    container.removeChild(d.element);
    other.appendChild(c.element);
    other.appendChild(d.element);
    sound.add(c.token, c.info);
    sound.add(d.token, d.info);
    await settle();
    expect(sound.clusterOf(c.token)!.layer.width).toBe(112);

    // The first group's pieces can no longer be measured, and both move.
    a.element.getBoundingClientRect = () => {
      throw new Error('gone wrong');
    };
    b.element.rect = { ...b.element.rect, left: 56 };
    d.element.rect = { ...d.element.rect, left: 56 };
    expect(() => frame()).not.toThrow();
    // Its views draw themselves again, and the other group went on.
    expect(broken.isMerged(a.token)).toBe(false);
    expect(broken.isMerged(b.token)).toBe(false);
    expect(sound.clusterOf(c.token)!.layer.width).toBe(108);
    // Nor does a write to the page under the broken group throw.
    expect(() => mutate()).not.toThrow();
    // Once its pieces can be measured again, the next change brings it back.
    delete (a.element as { getBoundingClientRect?: unknown })
      .getBoundingClientRect;
    mutate();
    expect(broken.clusterOf(a.token)!.layer.width).toBe(108);
  });
});

describe('detail', () => {
  const CELLS = 160_000;
  const PIXELS = 1_500_000;
  const of = (side: number) =>
    require('../glassGroup.web').detail(
      { x: 0, y: 0, width: side, height: side },
      3,
      CELLS,
      PIXELS,
      4,
      1
    ) as [number, number];

  it('keeps its floors for any shape a screen shows', () => {
    // Fine cells and sharp images while they fit the budget.
    expect(of(300)).toEqual([1, 3]);
    expect(of(1000)).toEqual([3, 1]);
    // Past the budget, the floors: cells of 4 px, one image pixel per px.
    expect(of(2000)).toEqual([4, 1]);
  });

  it('draws a shape far past the budget coarser, not at any cost', () => {
    const [cell, sharp] = of(4000);
    expect([cell, sharp]).toEqual([5, 0.5]);
    const area = 4000 * 4000;
    // No more than four times either budget.
    expect(area / (cell * cell)).toBeLessThanOrEqual(4 * CELLS);
    expect(area * sharp * sharp).toBeLessThanOrEqual(4 * PIXELS);
    // An image never has less than one pixel for 4 px.
    expect(of(20000)[1]).toBe(0.25);
  });
});

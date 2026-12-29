/**
 * GlassGroup on a page made of plain objects: where the pieces are is all the
 * group reads from the DOM, so the tests move them by hand and turn the frame
 * loop themselves.
 */
import type { GlassGroup, GlassPieceInfo } from '../glassGroup.web';
import { GLASS_LOOKS } from '../glassLook';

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
    return this.parentNode ? this.parentNode.isConnected : this.name === 'body';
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
  contains() {
    return false;
  }
  getBoundingClientRect() {
    return this.rect;
  }
  addEventListener() {}
  removeEventListener() {}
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
  requestAnimationFrame: (callback: () => void) => number;
};

/** What the group asked to hear of changes to the page with. */
let observers: Array<() => void> = [];

/** Tells the group the page was written to, as a MutationObserver would. */
const mutate = () => {
  for (const callback of observers) callback();
};

let body: FakeElement;
let container: FakeElement;
let frames: Array<() => void> = [];

/** Lets the group's queued work run. */
const settle = () => Promise.resolve().then(() => Promise.resolve());

/** Turns the frame loop `count` times. */
function frame(count = 1) {
  for (let i = 0; i < count; i++) {
    const due = frames;
    frames = [];
    for (const callback of due) callback();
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
  look = GLASS_LOOKS.clear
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
      tint: null,
      tintStrength: 0,
    },
  };
}

const originalFrame = page.requestAnimationFrame;

beforeEach(() => {
  jest.resetModules();
  Group = require('../glassGroup.web').GlassGroup;
  jest.useFakeTimers();
  frames = [];
  body = new FakeElement('body');
  container = new FakeElement();
  container.rect = { left: 0, top: 0, width: 400, height: 52 };
  body.appendChild(container);
  page.document = {
    body,
    createElement: (name: string) => new FakeElement(name),
    createElementNS: (_namespace: string, name: string) =>
      new FakeElement(name),
    getElementById: () => null,
  };
  page.devicePixelRatio = 2;
  page.requestAnimationFrame = (callback) => frames.push(callback);
  observers = [];
  page.MutationObserver = class {
    constructor(private readonly callback: () => void) {}
    observe() {
      observers.push(this.callback);
    }
    disconnect() {
      observers = observers.filter((other) => other !== this.callback);
    }
  };
});

afterEach(() => {
  jest.useRealTimers();
  delete page.document;
  delete page.devicePixelRatio;
  delete page.MutationObserver;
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
    expect(cluster.look).toBe(GLASS_LOOKS.clear);
    // Both pieces and the room a fillet can take.
    expect(cluster.layer).toEqual({ x: 0, y: 0, width: 112, height: 52 });
    // The backdrop layer is wider by what the blur of the glass needs.
    expect(cluster.backdrop).toEqual({
      x: -5,
      y: -5,
      width: 122,
      height: 62,
    });
    expect(cluster.around.width).toBeGreaterThan(cluster.layer.width + 40);
    expect(cluster.mask).toMatch(/^url\(data:image\/png/);
    // Two pixels per px on this screen.
    expect(cluster.light.width).toBe(224);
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
    const b = piece(56, 52, GLASS_LOOKS.regular);
    const c = piece(112);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    group.add(c.token, c.info);
    await settle();
    // Each is drawn as a shape of its own, with its own look.
    expect(group.clusterOf(a.token)!.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.layer.width).toBe(52);
    expect(group.clusterOf(b.token)!.look).toBe(GLASS_LOOKS.regular);
    expect(group.clusterOf(c.token)!.layer.width).toBe(52);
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
    expect(rest.light.width).toBe(rest.layer.width * 2);

    b.element.rect = { ...b.element.rect, left: 306 };
    frame();
    const moving = group.clusterOf(a.token)!;
    expect(moving.light.width).toBe(moving.layer.width);

    frame(3);
    const stopped = group.clusterOf(a.token)!;
    expect(stopped).not.toBe(moving);
    expect(stopped.layer).toEqual(moving.layer);
    expect(stopped.light.width).toBe(stopped.layer.width * 2);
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

  it('stops asking for frames once the pieces have been still for a while', async () => {
    const { group } = mount(24);
    const a = piece(0);
    const b = piece(60);
    group.add(a.token, a.info);
    group.add(b.token, b.info);
    await settle();
    frame(40);
    expect(frames).toHaveLength(0);
    // It looks again a few times a second.
    jest.advanceTimersByTime(300);
    expect(frames).toHaveLength(1);
    frame();
    expect(frames).toHaveLength(0);
  });
});

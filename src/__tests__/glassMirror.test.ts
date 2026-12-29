import { FakeElement, FakeText, div, styleOf } from '../__fixtures__/fakeDom';
import type {
  MirrorElement,
  MirrorEvent,
  MirrorMutation,
} from '../glassMirrorDom.web';
import { MIRROR_LIMITS, mirrorReports, mountMirror } from '../glassMirror.web';
import type { MirrorHandle, MirrorState } from '../glassMirror.web';
import { MIRROR_SOLID_FILTER } from '../glassMirrorFilter.web';
import { MIRROR_ATTRIBUTE, SCROLL_ATTRIBUTE } from '../glassMirrorTree.web';

type Listener = (event: MirrorEvent) => void;

/** The browser globals the mirror reads, backed by the fake DOM. */
function install() {
  const frames: Array<() => void> = [];
  const listeners = new Map<string, Set<Listener>>();
  const observers: FakeObserver[] = [];

  class FakeObserver {
    targets: MirrorElement[] = [];
    constructor(readonly callback: (records: MirrorMutation[]) => void) {
      observers.push(this);
    }
    observe(target: MirrorElement) {
      this.targets.push(target);
    }
    disconnect() {
      this.targets = [];
    }
    takeRecords(): MirrorMutation[] {
      return [];
    }
  }

  const body = new FakeElement('BODY', {}, { width: 400, height: 600 });
  const html = new FakeElement('HTML', {}, { width: 400, height: 600 }).add(
    body
  );
  const find = (root: FakeElement, id: string): FakeElement | null => {
    if (root.getAttribute('id') === id) return root;
    for (const child of root.elements) {
      const found = find(child, id);
      if (found) return found;
    }
    return null;
  };
  const draws = { count: 0 };
  const document = {
    body,
    documentElement: html,
    createElement: (name: string) => {
      const element = new FakeElement(name.toUpperCase());
      if (name === 'canvas') {
        Object.assign(element, {
          getContext: () => ({
            clearRect() {},
            drawImage() {
              draws.count += 1;
            },
          }),
        });
      }
      return element;
    },
    createElementNS: (_: string, name: string) => new FakeElement(name),
    getElementById: (id: string) => find(html, id),
    getAnimations: () => [],
    addEventListener(type: string, listener: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: Listener) {
      listeners.get(type)?.delete(listener);
    },
  };
  const globals = globalThis as Record<string, unknown>;
  const names = [
    'document',
    'getComputedStyle',
    'MutationObserver',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ];
  const before = names.map((name) => globals[name]);
  globals.document = document;
  globals.getComputedStyle = styleOf;
  globals.MutationObserver = FakeObserver;
  globals.requestAnimationFrame = (callback: () => void) =>
    frames.push(callback);
  globals.cancelAnimationFrame = () => frames.splice(0);

  // The engine tells a burst from quiet by the clock: the tests move it.
  let time = 1000000;
  const now = jest.spyOn(Date, 'now').mockImplementation(() => time);
  const precise = jest
    .spyOn(globalThis.performance, 'now')
    .mockImplementation(() => time);

  return {
    body,
    listeners,
    observers,
    draws,
    /** How many frames are waiting to run. */
    waiting: () => frames.length,
    /** Lets `ms` pass, running the frames that fall due, one every 16 ms. */
    wait(ms: number) {
      for (let passed = 0; passed < ms; passed += 16) {
        time += 16;
        for (const frame of frames.splice(0)) frame();
      }
    },
    /** Runs the frames that are waiting, and the ones they ask for, a few times over. */
    flush(rounds = 3) {
      for (let round = 0; round < rounds; round++) {
        for (const frame of frames.splice(0)) frame();
      }
    },
    send(type: string, target: unknown) {
      for (const listener of listeners.get(type) ?? []) listener({ target });
    },
    mutate(records: Array<Partial<MirrorMutation>>) {
      for (const observer of observers) {
        observer.callback(
          records.map((record) => ({
            attributeName: null,
            removedNodes: { length: 0 },
            ...record,
          })) as MirrorMutation[]
        );
      }
    },
    restore() {
      now.mockRestore();
      precise.mockRestore();
      names.forEach((name, index) => {
        if (before[index] === undefined) delete globals[name];
        else globals[name] = before[index];
      });
    },
  };
}

/** body > app > [scroller > content > rows, glass > anchor > host] */
function scene(body: FakeElement) {
  const rows = Array.from({ length: 6 }, (_, index) =>
    div(
      { left: 0, top: index * 100, width: 400, height: 100 },
      { 'class': 'row', 'data-testid': `row-${index}` },
      { display: 'flex', position: 'relative', zIndex: '0' }
    ).add(div().add(new FakeText(`Row ${index}`)))
  );
  const content = div(
    { left: 0, top: 0, width: 400, height: 600 },
    {},
    { display: 'flex', position: 'relative', zIndex: '0' }
  ).add(...rows);
  const scroller = div(
    { left: 0, top: 0, width: 400, height: 300 },
    { id: 'scroller', class: 'scroll' },
    { position: 'relative', zIndex: '0', overflowY: 'auto', display: 'flex' }
  ).add(content);
  const host = div({ left: 50, top: 100, width: 200, height: 60 });
  const anchor = div({ left: 50, top: 100, width: 200, height: 60 }).add(host);
  const glass = div(
    { left: 50, top: 100, width: 200, height: 60 },
    {},
    { position: 'absolute', zIndex: '0' }
  ).add(anchor);
  const app = div(
    { left: 0, top: 0, width: 400, height: 300 },
    {},
    { backgroundColor: 'rgb(20, 10, 46)', overflowY: 'hidden' }
  ).add(scroller, glass);
  body.add(app);
  return { rows, content, scroller, host, anchor, glass, app };
}

describe('mountMirror', () => {
  let page: ReturnType<typeof install>;
  let mounted: MirrorHandle[] = [];
  const zone = MIRROR_LIMITS.zone;

  beforeEach(() => {
    page = install();
    MIRROR_LIMITS.zone = 60;
  });

  afterEach(() => {
    // The engine keeps its mirrors and its pending frame between tests.
    for (const mirror of mounted) mirror.destroy();
    mounted = [];
    MIRROR_LIMITS.zone = zone;
    page.restore();
  });

  const mount = () => {
    const tree = scene(page.body);
    const states: MirrorState[] = [];
    const mirror = mountMirror(tree.anchor, tree.host, (state) =>
      states.push(state)
    )!;
    mounted.push(mirror);
    page.flush();
    const stage = tree.host.elements[0]!;
    // stage > [backing, layer of app > [copy of scroller, layer of glass]]
    const appLayer = stage?.elements[1];
    const copy = appLayer?.elements[0];
    return { ...tree, states, mirror, stage, appLayer, copy };
  };

  it('copies what is behind the glass into the host, nothing else', () => {
    const { states, stage, appLayer, copy, scroller, glass } = mount();
    expect(states).toEqual(['live']);
    expect(stage.getAttribute(MIRROR_ATTRIBUTE)).toBe('');
    expect(stage.getAttribute('inert')).toBe('');
    expect(stage.getAttribute('aria-hidden')).toBe('true');
    // The chain stops at the app, whose solid background covers the glass.
    expect(appLayer!.style.get('background-color')).toBe('rgb(20, 10, 46)');
    expect(appLayer!.style.get('overflow')).toBe('hidden');
    expect(appLayer!.elements).toHaveLength(2);
    expect(copy!.getAttribute('class')).toBe('scroll');
    expect(copy!.getAttribute('id')).toBeNull();
    expect(copy!.getAttribute(SCROLL_ATTRIBUTE)).toBe('');
    // The glass is not behind itself.
    const glassLayer = appLayer!.elements[1]!;
    expect(glassLayer.elements).toHaveLength(0);
    expect(scroller.contains(glass)).toBe(false);
    expect(mirrorReports()).toEqual([
      expect.objectContaining({ state: 'live', layers: 2, roots: 1 }),
    ]);
  });

  it('holds each copy where its original is', () => {
    const { appLayer, copy } = mount();
    // The glass is at 50, 100 and the app at 0, 0.
    expect(appLayer!.style.get('transform')).toBe('translate(-50px, -100px)');
    expect(copy!.style.get('left')).toBe('0px');
    expect(copy!.style.get('top')).toBe('0px');
    expect(copy!.style.get('width')).toBe('400px');
    expect(copy!.style.get('position')).toBe('absolute');
  });

  it('copies rows near the glass and keeps the rest as empty boxes', () => {
    const { copy } = mount();
    const rows = copy!.elements[0]!.elements;
    expect(rows).toHaveLength(6);
    // The zone runs from 40 to 220: rows 0 to 2 reach it.
    expect(rows.map((row) => row.elements.length)).toEqual([1, 1, 1, 0, 0, 0]);
    expect(rows[5]!.style.get('height')).toBe('100px');
    expect(rows[0]!.getAttribute('data-testid')).toBeNull();
  });

  it('follows a scroll, an attribute, text and a new child', () => {
    const { copy, scroller, content, rows } = mount();
    scroller.scrollTop = 30;
    page.send('scroll', scroller);
    expect(copy!.scrollTop).toBe(30);

    rows[0]!.setAttribute('class', 'row picked');
    page.mutate([
      { type: 'attributes', target: rows[0]!, attributeName: 'class' },
    ]);
    const copies = copy!.elements[0]!;
    expect(copies.elements[0]!.getAttribute('class')).toBe('row picked');

    const text = rows[1]!.elements[0]!.children[0] as FakeText;
    text.data = 'Changed';
    page.mutate([{ type: 'characterData', target: text }]);
    const label = copies.elements[1]!.elements[0]!.children[0] as FakeText;
    expect(label.data).toBe('Changed');

    const added = div(
      { left: 0, top: 100, width: 400, height: 20 },
      { class: 'banner' },
      { display: 'flex' }
    );
    content.insertBefore(added, rows[1]!);
    page.mutate([{ type: 'childList', target: content }]);
    page.flush();
    expect(copies.elements[1]!.getAttribute('class')).toBe('banner');
    expect(copies.elements).toHaveLength(7);
  });

  it('finds content that a class change brought behind the glass', () => {
    const { copy, rows } = mount();
    const copies = copy!.elements[0]!;
    // Row 4 sits at 400, far from the glass: an empty box.
    expect(copies.elements[4]!.elements).toHaveLength(0);
    // A class moves it behind the glass, as a screen that is shown would.
    rows[4]!.box.top = 110;
    rows[4]!.setAttribute('class', 'row shown');
    page.mutate([
      { type: 'attributes', target: rows[4]!, attributeName: 'class' },
    ]);
    page.flush();
    expect(copies.elements[4]!.getAttribute('class')).toBe('row shown');
    expect(copies.elements[4]!.elements).toHaveLength(1);
  });

  it('looks once more when the page goes quiet after such a change', () => {
    const { copy, rows } = mount();
    const copies = copy!.elements[0]!;
    page.mutate([
      { type: 'attributes', target: rows[0]!, attributeName: 'style' },
    ]);
    page.flush();
    // The original moves with no further word, as at the end of a transition.
    rows[5]!.box.top = 120;
    page.wait(600);
    expect(copies.elements[5]!.elements).toHaveLength(1);
  });

  it('finds a hidden sibling of the way to the glass once it shows', () => {
    const { app, glass, appLayer } = mount();
    const screen = div(
      { left: 0, top: 0, width: 0, height: 0 },
      { class: 'screen hidden' },
      { position: 'relative', zIndex: '0', display: 'none' }
    ).add(div());
    app.insertBefore(screen, glass);
    page.mutate([{ type: 'childList', target: app }]);
    page.flush();
    expect(appLayer!.elements).toHaveLength(2);
    // It is shown by its style alone, and it was never a copy.
    screen.box = { left: 0, top: 0, width: 400, height: 300 };
    screen.computed = { position: 'relative', zIndex: '0', display: 'flex' };
    screen.setAttribute('class', 'screen');
    page.mutate([
      { type: 'attributes', target: screen, attributeName: 'class' },
    ]);
    page.flush();
    expect(appLayer!.elements).toHaveLength(3);
    expect(appLayer!.elements[1]!.getAttribute('class')).toBe('screen');
  });

  it('keeps drawing a canvas behind the glass while the page is idle', () => {
    const tree = scene(page.body);
    const canvas = new FakeElement(
      'CANVAS',
      {},
      { left: 60, top: 110, width: 100, height: 40 }
    );
    tree.rows[1]!.add(canvas);
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    page.wait(2000);
    const before = page.draws.count;
    expect(before).toBeGreaterThan(0);
    page.wait(1000);
    expect(page.draws.count).toBeGreaterThan(before + 30);
    expect(page.waiting()).toBeGreaterThan(0);
  });

  it('goes quiet when nothing behind the glass can change by itself', () => {
    mount();
    page.wait(2000);
    expect(page.waiting()).toBe(0);
  });

  it('places copies in the px of a scaled ancestor', () => {
    const tree = scene(page.body);
    // The app is drawn at 0.8 of its layout: every rect shrinks toward 0, 0.
    const shrink = (element: FakeElement) => {
      element.laid = { width: element.box.width, height: element.box.height };
      element.box = {
        left: element.box.left * 0.8,
        top: element.box.top * 0.8,
        width: element.box.width * 0.8,
        height: element.box.height * 0.8,
      };
      element.elements.forEach(shrink);
    };
    shrink(tree.app);
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    const appLayer = tree.host.elements[0]!.elements[1]!;
    // The glass is at 50, 100 of the app's own px, and the mirror sits in it.
    expect(appLayer.style.get('transform')).toBe('translate(-50px, -100px)');
    expect(appLayer.style.get('width')).toBe('400px');
    const copy = appLayer.elements[0]!;
    expect(copy.style.get('left')).toBe('0px');
    expect(copy.style.get('width')).toBe('400px');
  });

  it('keeps the backdrop its size under a glass that is pressed larger', () => {
    const tree = scene(page.body);
    for (const element of [tree.glass, tree.anchor, tree.host]) {
      element.laid = { width: 200, height: 60 };
      element.box = { left: 48, top: 99.4, width: 204, height: 61.2 };
    }
    const mirror = mountMirror(tree.anchor, tree.host, () => {})!;
    mounted.push(mirror);
    page.flush();
    const appLayer = tree.host.elements[0]!.elements[1]!;
    // Drawn 1.02 times larger with the glass, so made that much smaller.
    expect(appLayer.style.get('transform')).toBe(
      'translate(-47.059px, -97.451px) scale(0.98039)'
    );
    expect(appLayer.elements[1]!.style.get('transform')).toBe(
      'translate(48px, 99.4px) scale(1.02)'
    );
  });

  it('looks for its backdrop again when an ancestor stops being solid', () => {
    const { app } = mount();
    expect(mirrorReports()[0]!.layers).toBe(2);
    app.computed = { backgroundColor: 'rgba(0, 0, 0, 0)', overflowY: 'hidden' };
    page.mutate([{ type: 'attributes', target: app, attributeName: 'style' }]);
    page.flush();
    // Past the app now, up to the body.
    expect(mirrorReports()[0]!.layers).toBe(3);
  });

  it('leaves no stage behind when a rebuild runs out of budget', () => {
    const { app, host, states } = mount();
    const copies = MIRROR_LIMITS.copies;
    MIRROR_LIMITS.copies = 4;
    try {
      app.computed = { backgroundColor: 'rgba(0, 0, 0, 0)' };
      page.mutate([
        { type: 'attributes', target: app, attributeName: 'style' },
      ]);
      page.flush();
      expect(states).toEqual(['live', 'failed']);
      expect(host.elements).toHaveLength(0);
    } finally {
      MIRROR_LIMITS.copies = copies;
    }
    page.wait(4000);
    page.send('scroll', page.body);
    page.flush();
    expect(states).toEqual(['live', 'failed', 'live']);
    expect(host.elements).toHaveLength(1);
  });

  it('gives up on a backdrop past its budget, and says so', () => {
    const copies = MIRROR_LIMITS.copies;
    MIRROR_LIMITS.copies = 4;
    try {
      const { states, host } = mount();
      expect(states).toEqual(['failed']);
      expect(host.elements).toHaveLength(0);
    } finally {
      MIRROR_LIMITS.copies = copies;
    }
  });

  it('gives up on a glass past the largest area', () => {
    const area = MIRROR_LIMITS.area;
    MIRROR_LIMITS.area = 100;
    try {
      expect(mount().states).toEqual(['failed']);
    } finally {
      MIRROR_LIMITS.area = area;
    }
  });

  it('leaves nothing in the page when it is destroyed', () => {
    const { mirror, host } = mount();
    const count = (tag: string): number =>
      page.body.elements.filter((child) => child.tagName === tag).length;
    expect(count('svg')).toBe(1);
    expect(page.body.elements.some((child) => child.tagName === 'STYLE')).toBe(
      true
    );
    const filter = page.body.elements.find((child) => child.tagName === 'svg')!
      .elements[0]!;
    expect(filter.getAttribute('id')).toBe(MIRROR_SOLID_FILTER);

    mirror.destroy();
    expect(host.elements).toHaveLength(0);
    expect(count('svg')).toBe(0);
    expect(count('STYLE')).toBe(0);
    expect(mirrorReports()).toEqual([]);
    expect(page.observers.every((observer) => !observer.targets.length)).toBe(
      true
    );
    for (const [, set] of page.listeners) expect(set.size).toBe(0);
    // Destroying twice is harmless.
    mirror.destroy();
  });

  it('keeps its filters for as long as one mirror is left', () => {
    const first = mount();
    const second = mountMirror(first.anchor, div(), () => {})!;
    mounted.push(second);
    const svgs = (): number =>
      page.body.elements.filter((child) => child.tagName === 'svg').length;
    first.mirror.destroy();
    expect(svgs()).toBe(1);
    second.destroy();
    expect(svgs()).toBe(0);
  });
});

it('mountMirror returns null where there is no page', () => {
  expect(mountMirror({}, {}, () => {})).toBeNull();
});

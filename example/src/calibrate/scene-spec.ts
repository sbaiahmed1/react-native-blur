/**
 * The calibration scene format: one scene as plain JSON, drawn the same by
 * the iOS app and by react-native-web, so a capture of one can be compared
 * with a capture of the other pixel for pixel. No React and no DOM in here.
 */

/** The scene area in pt. Everything a scene draws is inside it. */
export const SCENE_WIDTH = 390;
export const SCENE_HEIGHT = 600;

/**
 * The frame a cropper finds the scene by in a screenshot: one magenta bar
 * above the scene and one below, each as wide as the scene. Glass and blur
 * reach far past their own outline for what they show (regular glass more
 * than 44 pt), so the bars and the code strip are markers: a capture script
 * reads them, has them hidden, and only then takes the picture.
 */
export const FRAME_COLOR = '#FF00FF';
/** Height in pt of each bar. */
export const FRAME_BAR = 4;
/** Distance in pt between a bar and the scene. */
export const FRAME_GAP = 40;
/** Width in pt of the surround left of the scene, which keeps it off the screen's edge. */
export const FRAME_SIDE = 1;

/**
 * The strip under the lower bar. It is red while the backdrop loads,
 * yellow when it failed to load, and once the scene is drawn it shows `code`
 * as bits, most significant first: green for 1 and blue for 0.
 */
export const CODE_BITS = 16;
export const CODE_CELL_WIDTH = 24;
export const CODE_HEIGHT = 4;
/** Distance in pt from the scene's left edge to the first cell. */
export const CODE_INSET = 3;
export const CODE_COLORS = {
  one: '#00FF00',
  zero: '#0000FF',
  loading: '#FF0000',
  failed: '#FFFF00',
} as const;

/** The whole frame: bars, gaps, scene and code strip. */
export const FRAME_WIDTH = SCENE_WIDTH + 2 * FRAME_SIDE;
export const FRAME_HEIGHT =
  SCENE_HEIGHT + 2 * FRAME_GAP + 2 * FRAME_BAR + CODE_HEIGHT;

/**
 * What lies around the scene on every platform, by the scene's colour scheme:
 * the plain background of a screen. Effects at the scene's border see it.
 */
export const SURROUND_COLORS = { light: '#F2F2F7', dark: '#000000' } as const;

/** The backdrops that ship with the example app, 1170x1800 px each. */
export const BACKDROP_IDS = [
  'photo',
  'grid',
  'light',
  'dark',
  'detail',
  'edges',
] as const;
export type BackdropId = (typeof BACKDROP_IDS)[number];

/** A backdrop: a bundled one by id, or any 1170x1800 px image by URL. */
export type BackdropSpec = BackdropId | { uri: string };

/** Where the black and white edges of the `edges` backdrop are, in pt. */
export const EDGES_BACKDROP = { vertical: 195, horizontal: 300 } as const;

export type SceneScheme = 'light' | 'dark';
export type SceneGlassType = 'clear' | 'regular';

/** One LiquidGlassView, in pt from the scene's top left corner. */
export interface GlassSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  /** One radius for all four corners. */
  radius?: number;
  /** Corner radii clockwise from the top left: [tl, tr, br, bl]. Wins over `radius`. */
  radii?: [number, number, number, number];
  /** Left out, the library's default applies. */
  glassType?: SceneGlassType;
  /** `glassTintColor`. Left out, the glass has no tint. */
  tint?: string;
  /** `glassOpacity`. Left out, the library's default applies. */
  opacity?: number;
}

/** Glass views inside one LiquidGlassContainer, which fills the scene. */
export interface GroupSpec {
  spacing: number;
  views: GlassSpec[];
}

export const PROGRESSIVE_DIRECTIONS = [
  'blurredTopClearBottom',
  'blurredBottomClearTop',
  'blurredCenterClearTopAndBottom',
  'blurredLeftToClearRight',
  'blurredRightToClearLeft',
  'blurredTopAndBottomClearCenter',
] as const;
export type SceneDirection = (typeof PROGRESSIVE_DIRECTIONS)[number];
export type SceneFadeCurve = 'easeIn' | 'smooth';

/** One ProgressiveBlurView, in pt from the scene's top left corner. */
export interface ProgressiveSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  blurAmount?: number;
  direction?: SceneDirection;
  fadeCurve?: SceneFadeCurve;
  startOffset?: number;
  /** A material name such as `regular` or `systemThinMaterial`. */
  blurType?: string;
}

export interface SceneSpec {
  /** Names the capture files: letters, digits, `-`, `_` and `.` only. */
  id: string;
  backdrop: BackdropSpec;
  scheme: SceneScheme;
  /** Drawn in this order above the backdrop: progressive, views, groups. */
  progressive?: ProgressiveSpec[];
  views?: GlassSpec[];
  groups?: GroupSpec[];
  /**
   * Where the backdrop has a black and white edge, in pt: `vertical` is the x
   * of an edge that runs top to bottom, `horizontal` the y of one that runs
   * left to right. The scorer recovers the blur of a progressive view from
   * them. The `edges` backdrop has them without saying so.
   */
  edges?: { vertical?: number; horizontal?: number };
  /** `check` marks a scene that measures the harness and is left out of means. */
  kind?: 'check';
}

const fail = (path: string, problem: string): never => {
  throw new Error(`Scene spec: ${path} ${problem}`);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function number(
  source: Record<string, unknown>,
  key: string,
  path: string
): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail(`${path}.${key}`, 'must be a number');
  }
  return value;
}

function optionalNumber(
  source: Record<string, unknown>,
  key: string,
  path: string
): number | undefined {
  return source[key] === undefined ? undefined : number(source, key, path);
}

function optionalString(
  source: Record<string, unknown>,
  key: string,
  path: string
): string | undefined {
  const value = source[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    return fail(`${path}.${key}`, 'must be a string');
  }
  return value;
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string
): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) {
    return fail(path, `must be one of ${allowed.join(', ')}`);
  }
  return found;
}

function list(value: unknown, path: string): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return fail(path, 'must be a list');
  return value;
}

function rect(source: unknown, path: string): Record<string, unknown> {
  if (!isRecord(source)) return fail(path, 'must be an object');
  for (const key of ['x', 'y', 'width', 'height']) number(source, key, path);
  return source;
}

function parseGlass(source: unknown, path: string): GlassSpec {
  const value = rect(source, path);
  const glass: GlassSpec = {
    x: number(value, 'x', path),
    y: number(value, 'y', path),
    width: number(value, 'width', path),
    height: number(value, 'height', path),
  };
  const radius = optionalNumber(value, 'radius', path);
  if (radius !== undefined) glass.radius = radius;
  if (value.radii !== undefined) {
    const radii = list(value.radii, `${path}.radii`);
    const [tl, tr, br, bl] = radii;
    if (
      radii.length !== 4 ||
      typeof tl !== 'number' ||
      typeof tr !== 'number' ||
      typeof br !== 'number' ||
      typeof bl !== 'number'
    ) {
      return fail(`${path}.radii`, 'must be four numbers');
    }
    glass.radii = [tl, tr, br, bl];
  }
  if (value.glassType !== undefined) {
    glass.glassType = oneOf(
      value.glassType,
      ['clear', 'regular'] as const,
      `${path}.glassType`
    );
  }
  const tint = optionalString(value, 'tint', path);
  if (tint !== undefined) glass.tint = tint;
  const opacity = optionalNumber(value, 'opacity', path);
  if (opacity !== undefined) glass.opacity = opacity;
  return glass;
}

function parseProgressive(source: unknown, path: string): ProgressiveSpec {
  const value = rect(source, path);
  const progressive: ProgressiveSpec = {
    x: number(value, 'x', path),
    y: number(value, 'y', path),
    width: number(value, 'width', path),
    height: number(value, 'height', path),
  };
  const radius = optionalNumber(value, 'radius', path);
  if (radius !== undefined) progressive.radius = radius;
  const blurAmount = optionalNumber(value, 'blurAmount', path);
  if (blurAmount !== undefined) progressive.blurAmount = blurAmount;
  const startOffset = optionalNumber(value, 'startOffset', path);
  if (startOffset !== undefined) progressive.startOffset = startOffset;
  if (value.direction !== undefined) {
    progressive.direction = oneOf(
      value.direction,
      PROGRESSIVE_DIRECTIONS,
      `${path}.direction`
    );
  }
  if (value.fadeCurve !== undefined) {
    progressive.fadeCurve = oneOf(
      value.fadeCurve,
      ['easeIn', 'smooth'] as const,
      `${path}.fadeCurve`
    );
  }
  const blurType = optionalString(value, 'blurType', path);
  if (blurType !== undefined) progressive.blurType = blurType;
  return progressive;
}

function parseBackdrop(value: unknown): BackdropSpec {
  if (isRecord(value)) {
    if (typeof value.uri !== 'string' || value.uri === '') {
      return fail('backdrop.uri', 'must be a URL');
    }
    return { uri: value.uri };
  }
  return oneOf(value, BACKDROP_IDS, 'backdrop');
}

/** Checks a scene that came from JSON and returns it typed. Throws on the first problem. */
export function parseSceneSpec(source: unknown): SceneSpec {
  if (!isRecord(source)) return fail('scene', 'must be an object');
  const id = source.id;
  if (typeof id !== 'string' || !/^[A-Za-z0-9._-]+$/.test(id)) {
    return fail('id', 'must be made of letters, digits, ".", "_" and "-"');
  }
  const spec: SceneSpec = {
    id,
    backdrop: parseBackdrop(source.backdrop),
    scheme: oneOf(source.scheme, ['light', 'dark'] as const, 'scheme'),
  };
  const progressive = list(source.progressive, 'progressive').map(
    (item, index) => parseProgressive(item, `progressive[${index}]`)
  );
  if (progressive.length > 0) spec.progressive = progressive;
  const views = list(source.views, 'views').map((item, index) =>
    parseGlass(item, `views[${index}]`)
  );
  if (views.length > 0) spec.views = views;
  const groups = list(source.groups, 'groups').map((item, index) => {
    const path = `groups[${index}]`;
    if (!isRecord(item)) return fail(path, 'must be an object');
    return {
      spacing: number(item, 'spacing', path),
      views: list(item.views, `${path}.views`).map((view, viewIndex) =>
        parseGlass(view, `${path}.views[${viewIndex}]`)
      ),
    };
  });
  if (groups.length > 0) spec.groups = groups;
  if (source.edges !== undefined) {
    if (!isRecord(source.edges)) return fail('edges', 'must be an object');
    const vertical = optionalNumber(source.edges, 'vertical', 'edges');
    const horizontal = optionalNumber(source.edges, 'horizontal', 'edges');
    spec.edges = {};
    if (vertical !== undefined) spec.edges.vertical = vertical;
    if (horizontal !== undefined) spec.edges.horizontal = horizontal;
  }
  if (source.kind !== undefined) {
    spec.kind = oneOf(source.kind, ['check'] as const, 'kind');
  }
  return spec;
}

const BASE64URL =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Decodes base64url (or base64) holding UTF-8 text. Works without `atob`. */
export function decodeBase64Url(encoded: string): string {
  let escaped = '';
  let buffer = 0;
  let bits = 0;
  for (const char of encoded) {
    if (char === '=') break;
    const normal = char === '+' ? '-' : char === '/' ? '_' : char;
    const value = BASE64URL.indexOf(normal);
    if (value < 0) throw new Error('Scene spec: not base64url');
    buffer = buffer * 64 + value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      const rest = 2 ** bits;
      const byte = Math.floor(buffer / rest);
      buffer %= rest;
      escaped += `%${byte < 16 ? '0' : ''}${byte.toString(16)}`;
    }
  }
  // The bytes are UTF-8, which is what percent-encoding carries.
  return decodeURIComponent(escaped);
}

/** The scene a `?spec=` value holds. Throws when it is not a valid scene. */
export function decodeSceneSpec(encoded: string): SceneSpec {
  let json: unknown;
  try {
    json = JSON.parse(decodeBase64Url(encoded));
  } catch {
    throw new Error('Scene spec: ?spec= is not base64url JSON');
  }
  return parseSceneSpec(json);
}

/** The `&code=` value as the number the strip draws, or 0. */
export function parseCode(value: unknown): number {
  const code = typeof value === 'string' ? Number.parseInt(value, 10) : NaN;
  if (!Number.isInteger(code) || code < 0 || code >= 2 ** CODE_BITS) return 0;
  return code;
}

/** The bits of `code` as the strip draws them, most significant first. */
export function codeBits(code: number): boolean[] {
  return Array.from(
    { length: CODE_BITS },
    (_, index) => Math.floor(code / 2 ** (CODE_BITS - 1 - index)) % 2 === 1
  );
}

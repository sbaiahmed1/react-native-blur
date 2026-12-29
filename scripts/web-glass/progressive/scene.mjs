// A lab scene and its place on the page, shared by the page (lab.tsx) and the
// scripts that read its screenshots.

/** Grey margin around the view, in CSS px. The markers sit in it. */
export const MARGIN = 32;
/** Side of a corner marker in CSS px. */
export const MARKER = 16;
/** Bits of the scene id drawn in the top margin: blue is 1, red is 0. */
export const BITS = 10;
/** Two more bits after the id name the engine the library found, as its place in this list. */
export const ENGINES_FOUND = ['blink', 'webkit', 'gecko'];
/** The two sides of the edge target. Neither clips when a blur overshoots. */
export const DARK = '#202020';
export const LIGHT = '#e0e0e0';
export const DARK_LEVEL = 0x20;
export const LIGHT_LEVEL = 0xe0;

/** The x of bit `bit` of the scene id, in CSS px from the left of the stage. */
export const bitCentre = (bit) => MARGIN + 16 + bit * 16;

export const DEFAULTS = {
  id: 0,
  /**
   * progressive: the library's view. plain: one backdrop-filter. stack: the
   * layers given. border: one backdrop-filter over a dark band of `band` px
   * along the top of the view. none: the bare target.
   */
  mode: 'progressive',
  amount: 20,
  curve: 'easeIn',
  direction: 'blurredTopClearBottom',
  offset: 0,
  type: 'regular',
  /** Length of the view along the fade, in CSS px. */
  along: 400,
  /** Length of the view across the fade, in CSS px. The edge of the target is in its middle. */
  across: 480,
  /** plain and border: the blur radius in px. */
  sigma: 0,
  /** border: the height of the dark band in px. */
  band: 0,
  /** plain: a CSS mask-image for the one layer. */
  mask: undefined,
  /** plain: a backdrop-filter value in place of blur(sigma), such as two blur() functions. */
  filter: undefined,
  /** plain: a CSS colour the layer is filled with in place of its backdrop-filter, to read what a mask does to plain content. */
  fill: undefined,
  /** stack: [{ r, m }] with a radius in px and a CSS mask-image. */
  layers: [],
  /** Layout viewport width for the viewport meta tag, 0 for the device width. */
  vw: 0,
};

const NUMBERS = [
  'id',
  'amount',
  'offset',
  'along',
  'across',
  'sigma',
  'band',
  'vw',
];

/** Reads a scene from a query string. */
export function parseScene(search) {
  const params = new URLSearchParams(search);
  const scene = { ...DEFAULTS };
  for (const [key, value] of params) {
    if (!(key in DEFAULTS)) continue;
    if (NUMBERS.includes(key)) scene[key] = Number(value);
    else if (key === 'layers') scene.layers = JSON.parse(value);
    else scene[key] = value;
  }
  return scene;
}

/** The query string of a scene, leaving out what equals the defaults. */
export function sceneQuery(scene) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(scene)) {
    if (!(key in DEFAULTS) || value === undefined) continue;
    if (key === 'layers') {
      if (value.length) params.set(key, JSON.stringify(value));
    } else if (value !== DEFAULTS[key]) params.set(key, String(value));
  }
  return params.toString();
}

/** True when the fade of `direction` runs along x. */
export const isHorizontal = (direction) =>
  direction === 'blurredLeftToClearRight' ||
  direction === 'blurredRightToClearLeft';

/** The size of the view and of the stage around it, in CSS px. */
export function sceneSize(scene) {
  const horizontal = isHorizontal(scene.direction);
  const width = horizontal ? scene.along : scene.across;
  const height = horizontal ? scene.across : scene.along;
  return {
    horizontal,
    width,
    height,
    stageWidth: width + 2 * MARGIN,
    stageHeight: height + 2 * MARGIN,
  };
}

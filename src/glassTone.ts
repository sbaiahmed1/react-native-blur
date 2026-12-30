/**
 * The colour of the web Liquid Glass, with no DOM in it: what a glass type
 * does to the colours behind it, and what a tint does to the glass. Both are
 * worked out as colour matrices, which the lens filter draws.
 */

/**
 * What a glass type does to a colour behind it, each channel from 0 to 1:
 *
 *     out = lift + (gain - dim * luma) * saturated
 *
 * where `luma` is the brightness of the colour and `saturated` the colour with
 * its saturation changed.
 */
export interface GlassTone {
  /** The glass's own light, added to every channel. */
  lift: number;
  /** How much of the backdrop comes through. */
  gain: number;
  /**
   * How much of `gain` is lost over a white backdrop. Dark glass dims what is
   * bright behind it, so it stays dark over a white page.
   */
  dim: number;
  /** Saturation of the backdrop, 1 leaves it unchanged. */
  saturation: number;
}

/**
 * How much a glass type blurs what is behind it. Thin glass blurs less: on iOS
 * a shape's thickness follows its smaller side.
 */
export interface GlassBlur {
  /** The Gaussian sigma in px on a shape whose smaller side is at most `thinSize`. */
  thin: number;
  /** The sigma on a shape whose smaller side is at least `thickSize`. */
  thick: number;
  thinSize: number;
  thickSize: number;
}

/**
 * How thick a shape `side` px on its smaller side is, from 0 for thin glass
 * to 1 for thick glass.
 */
export function thickness(
  sizes: Pick<GlassBlur, 'thinSize' | 'thickSize'>,
  side: number
): number {
  const span = sizes.thickSize - sizes.thinSize;
  return span > 0 ? clamp01((side - sizes.thinSize) / span) : 1;
}

/** The blur of a shape `side` px on its smaller side. */
export function blurFor(blur: GlassBlur, side: number): number {
  const t = thickness(blur, side);
  return Number((blur.thin + (blur.thick - blur.thin) * t).toFixed(2));
}

/**
 * How the `dim` of a tone follows the size of the glass. Thin dark glass dims
 * less: on iOS a white page reads 174 of 255 through a dark regular button
 * and 127 through a dark regular sheet.
 */
export interface GlassThinTone {
  /** The dim of a shape whose smaller side is at most `thinSize`. */
  dim: number;
  thinSize: number;
  /** The smaller side from which the tone's own dim holds. */
  thickSize: number;
}

/** The tone of a shape `side` px on its smaller side. */
export function toneFor(
  tone: GlassTone,
  thin: GlassThinTone,
  side: number
): GlassTone {
  const t = thickness(thin, side);
  if (t >= 1 || thin.dim === tone.dim) return tone;
  const dim = thin.dim + (tone.dim - thin.dim) * t;
  return { ...tone, dim: Number(dim.toFixed(3)) };
}

/** A shadow the glass casts on what is under it, as a CSS box shadow in black. */
export interface GlassCast {
  /** How far down it is moved, in px. */
  y: number;
  /** Its blur, as CSS box-shadow takes it: twice the Gaussian sigma, in px. */
  blur: number;
  /** How dark it is, 0 to 1. */
  alpha: number;
}

/**
 * The shadow of glass of a thickness (`thickness`) as a CSS box shadow, or
 * an empty text for no shadow.
 */
export function castCss(thin: GlassCast, thick: GlassCast, t: number): string {
  const mix = (a: number, b: number, digits: number): number =>
    Number((a + (b - a) * clamp01(t)).toFixed(digits));
  const alpha = mix(thin.alpha, thick.alpha, 3);
  if (!(alpha > 0)) return '';
  return `0 ${mix(thin.y, thick.y, 1)}px ${mix(thin.blur, thick.blur, 1)}px rgba(0, 0, 0, ${alpha})`;
}

/**
 * The frost of a glass type: besides the picture `GlassBlur` gives, which the
 * lens bends, the glass shows a far more blurred one that the lens does not
 * bend, and `share` is how much of what it shows is that one. Details stay
 * readable through frosted glass at a lower contrast.
 */
export interface GlassFrost {
  share: number;
  /** The Gaussian sigma of the far more blurred picture, in px. */
  sigma: number;
}

/**
 * How far past the glass its backdrop layer has to reach for the frost, in
 * px: two sigmas, so the far more blurred picture takes in what lies around
 * the glass, as it does on iOS, and is whole at the outline.
 */
export function frostReach(frost: GlassFrost): number {
  return frost.share > 0 && frost.sigma > 0 ? Math.ceil(2 * frost.sigma) : 0;
}

/**
 * The one blur that stands in for a blur and the frost together, a Gaussian
 * sigma in px: for glass whose lens filter does not draw the frost.
 */
export function standInBlur(blur: number, frost: GlassFrost): number {
  if (!(frost.share > 0 && frost.sigma > 0)) return blur;
  const share = clamp01(frost.share);
  return Number((share * frost.sigma + (1 - share) * blur).toFixed(2));
}

/** How `glassTintColor` colours a glass type. */
export interface GlassTintRule {
  /**
   * The share of its lightness a tint loses over black glass, 0 to 1. Over
   * white glass it loses none, and in between in proportion.
   */
  shade: number;
  /** How much more saturated the tint is over black glass, 1 for no change. */
  vivid: number;
  /** The share of `shade` a fully saturated tint is spared, 0 to 1. */
  keep: number;
}

/** A colour as red, green and blue, each from 0 to 1. */
export type Rgb = readonly [red: number, green: number, blue: number];

/**
 * A colour transform, `out = M * in + offset`, as the first three rows of an
 * feColorMatrix without the alpha column: for each of red, green and blue the
 * three factors and the offset.
 */
export type ColorAffine = readonly number[];

/** The weights of red, green and blue in the brightness of a colour (Rec. 709). */
export const LUMA: Rgb = [0.2126, 0.7152, 0.0722];

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** `scale * saturated(in) + offset` as a colour transform. */
export function saturationAffine(
  saturation: number,
  scale = 1,
  offset = 0
): ColorAffine {
  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      out.push(
        scale *
          ((row === column ? saturation : 0) + (1 - saturation) * LUMA[column]!)
      );
    }
    out.push(offset);
  }
  return out;
}

/** The transform that applies `first` and then `second`. */
export function composeAffine(
  second: ColorAffine,
  first: ColorAffine
): ColorAffine {
  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    const at = row * 4;
    for (let column = 0; column < 4; column++) {
      let sum = column === 3 ? second[at + 3]! : 0;
      for (let k = 0; k < 3; k++) {
        sum += second[at + k]! * first[k * 4 + column]!;
      }
      out.push(sum);
    }
  }
  return out;
}

/** What a transform makes of a colour, each channel clamped to 0 to 1. */
export function applyAffine(affine: ColorAffine, colour: Rgb): Rgb {
  const channel = (row: number): number =>
    clamp01(
      affine[row * 4]! * colour[0] +
        affine[row * 4 + 1]! * colour[1] +
        affine[row * 4 + 2]! * colour[2] +
        affine[row * 4 + 3]!
    );
  return [channel(0), channel(1), channel(2)];
}

/** What a glass type makes of a colour behind it. */
export function toneColor(tone: GlassTone, colour: Rgb): Rgb {
  const luma = LUMA[0] * colour[0] + LUMA[1] * colour[1] + LUMA[2] * colour[2];
  const through = tone.gain - tone.dim * luma;
  return applyAffine(
    saturationAffine(tone.saturation, through, tone.lift),
    colour
  );
}

/**
 * The `values` of an feColorMatrix that applies `affine` and leaves alpha
 * alone. Where nothing is behind the glass, as inside an ancestor that is
 * fading in, the glass stays clear: a matrix that set alpha would draw its
 * lift there as an opaque dark slab.
 *
 * With `opaque` the result has no alpha at all. That is for two pictures a
 * filter multiplies: a filter works on colours already multiplied by their
 * alpha, so pictures that are partly see-through would be multiplied by it
 * twice and come out too clear. The filter puts the alpha back afterwards.
 */
export function matrixValues(affine: ColorAffine, opaque = false): string {
  const cell = (value: number): string => String(Number(value.toFixed(4)));
  const rows: string[] = [];
  for (let row = 0; row < 3; row++) {
    const at = row * 4;
    rows.push(
      `${cell(affine[at]!)} ${cell(affine[at + 1]!)} ${cell(affine[at + 2]!)} 0 ${cell(affine[at + 3]!)}`
    );
  }
  rows.push(opaque ? '0 0 0 0 1' : '0 0 0 1 0');
  return rows.join(' ');
}

/**
 * The colour steps of a lens filter for a tone, as the filter draws them.
 *
 * A tone without `dim` is one matrix. With it the glass multiplies two
 * pictures of the backdrop: `colour` holds the saturated backdrop, halved and
 * raised by a quarter so that it stays between 0 and 1, and `through` how much
 * of it comes through at each pixel. Their product is
 * `2 * colour * through - 0.5 * through + lift`, which the filter then keeps
 * only where there was a backdrop: the lift would show on its own elsewhere.
 */
export type ToneSteps =
  | { kind: 'matrix'; affine: ColorAffine }
  | {
      kind: 'product';
      colour: ColorAffine;
      through: ColorAffine;
      lift: number;
    };

export function toneSteps(tone: GlassTone): ToneSteps {
  if (!(Math.abs(tone.dim) > 1e-4)) {
    return {
      kind: 'matrix',
      affine: saturationAffine(tone.saturation, tone.gain, tone.lift),
    };
  }
  const through: number[] = [];
  for (let row = 0; row < 3; row++) {
    through.push(
      -tone.dim * LUMA[0],
      -tone.dim * LUMA[1],
      -tone.dim * LUMA[2],
      tone.gain
    );
  }
  return {
    kind: 'product',
    colour: saturationAffine(tone.saturation, 0.5, 0.25),
    through,
    lift: tone.lift,
  };
}

/**
 * A tone as CSS filter functions, for a backdrop the lens filter is not on.
 * It leaves `dim` out, which no CSS function can draw, and takes the gain the
 * glass has over a mid grey instead.
 */
export function toneCss(tone: GlassTone): string {
  const gain = Math.max(tone.gain - tone.dim / 2, 0);
  // contrast(c) brightness(b) is b * (c * in + (1 - c) / 2).
  const brightness = gain + 2 * tone.lift;
  const contrast = brightness > 0 ? gain / brightness : 1;
  const number = (value: number): string => String(Number(value.toFixed(3)));
  return `saturate(${number(tone.saturation)}) contrast(${number(contrast)}) brightness(${number(brightness)})`;
}

function rgbToHsl([red, green, blue]: Rgb): [number, number, number] {
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const spread = max - min;
  if (spread === 0) return [0, 0, lightness];
  const saturation =
    lightness > 0.5 ? spread / (2 - max - min) : spread / (max + min);
  let hue: number;
  if (max === red) hue = (green - blue) / spread + (green < blue ? 6 : 0);
  else if (max === green) hue = (blue - red) / spread + 2;
  else hue = (red - green) / spread + 4;
  return [hue / 6, saturation, lightness];
}

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const upper =
    lightness < 0.5
      ? lightness * (1 + saturation)
      : lightness + saturation - lightness * saturation;
  const lower = 2 * lightness - upper;
  const channel = (shift: number): number => {
    const t = (((hue + shift) % 1) + 1) % 1;
    if (t < 1 / 6) return lower + (upper - lower) * 6 * t;
    if (t < 1 / 2) return upper;
    if (t < 2 / 3) return lower + (upper - lower) * (2 / 3 - t) * 6;
    return lower;
  };
  return [channel(1 / 3), channel(0), channel(-1 / 3)];
}

/**
 * A tint as it reads over black glass: darker and more saturated, with the
 * hue it has. A grey, white or black tint does not change. On iOS a blue of
 * 0, 122, 255 reads 0, 77, 177 over glass of level 59 and as itself over
 * white glass, while white reads white over both.
 */
export function shadedTint(tint: Rgb, rule: GlassTintRule): Rgb {
  const [hue, saturation, lightness] = rgbToHsl(tint);
  if (saturation === 0 || !(rule.shade > 0)) return tint;
  const lost = rule.shade * (1 - rule.keep * Math.pow(saturation, 8));
  return hslToRgb(
    hue,
    Math.min(saturation * rule.vivid, 1),
    lightness * (1 - clamp01(lost))
  );
}

/**
 * What a tint of `strength` (its own alpha times `glassOpacity`, 0 to 1) does
 * to the colour of the glass under it: the glass is blended with the tint,
 * and the tint is darker the darker the glass under it is.
 *
 *     out = (1 - strength) * glass + strength * (dark + (tint - dark) * luma)
 *
 * with `dark` the tint over black glass and `luma` the brightness of the
 * glass.
 */
export function tintAffine(
  tint: Rgb,
  strength: number,
  rule: GlassTintRule
): ColorAffine {
  const a = clamp01(strength);
  const dark = shadedTint(tint, rule);
  const out: number[] = [];
  for (let row = 0; row < 3; row++) {
    const rise = a * (tint[row]! - dark[row]!);
    for (let column = 0; column < 3; column++) {
      out.push((row === column ? 1 - a : 0) + rise * LUMA[column]!);
    }
    out.push(a * dark[row]!);
  }
  return out;
}

/**
 * The one colour a tint has over glass of brightness `luma`, for where it is
 * drawn as a flat layer and cannot follow what is under it.
 */
export function flatTint(tint: Rgb, rule: GlassTintRule, luma = 0.6): Rgb {
  const dark = shadedTint(tint, rule);
  return [
    dark[0] + (tint[0] - dark[0]) * luma,
    dark[1] + (tint[1] - dark[1]) * luma,
    dark[2] + (tint[2] - dark[2]) * luma,
  ];
}

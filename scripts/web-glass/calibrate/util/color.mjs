// Colour difference between two sRGB images: CIELAB under D65 and CIEDE2000.

const LINEAR = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LINEAR[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

// D65, the white of sRGB.
const XN = 0.95047;
const ZN = 1.08883;
const EPSILON = 216 / 24389;
const KAPPA = 24389 / 27;
const f = (t) => (t > EPSILON ? Math.cbrt(t) : (KAPPA * t + 16) / 116);

/** CIELAB of an 8-bit sRGB colour, written to `out` at `offset` as L, a, b. */
export function rgbToLab(r, g, b, out = new Float64Array(3), offset = 0) {
  const lr = LINEAR[r];
  const lg = LINEAR[g];
  const lb = LINEAR[b];
  const fx = f((0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / XN);
  const fy = f(0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb);
  const fz = f((0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / ZN);
  out[offset] = 116 * fy - 16;
  out[offset + 1] = 500 * (fx - fy);
  out[offset + 2] = 200 * (fy - fz);
  return out;
}

const RAD = Math.PI / 180;
const TWO_PI = 2 * Math.PI;
const POW_25_7 = 25 ** 7;

/**
 * CIEDE2000 colour difference of two CIELAB colours, with kL = kC = kH = 1.
 * After Sharma, Wu and Dalal, "The CIEDE2000 Color-Difference Formula:
 * Implementation Notes, Supplementary Test Data, and Mathematical
 * Observations" (2005). The tests run their 34 pairs.
 */
export function deltaE00(L1, a1, b1, L2, a2, b2) {
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const meanC7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(meanC7 / (meanC7 + POW_25_7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  let h1p = C1p === 0 ? 0 : Math.atan2(b1, a1p);
  if (h1p < 0) h1p += TWO_PI;
  let h2p = C2p === 0 ? 0 : Math.atan2(b2, a2p);
  if (h2p < 0) h2p += TWO_PI;

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  const grey = C1p * C2p === 0;
  let dhp = 0;
  if (!grey) {
    dhp = h2p - h1p;
    if (dhp > Math.PI) dhp -= TWO_PI;
    else if (dhp < -Math.PI) dhp += TWO_PI;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp / 2);

  const meanL = (L1 + L2) / 2;
  const meanCp = (C1p + C2p) / 2;
  let meanH = h1p + h2p;
  if (!grey) {
    if (Math.abs(h1p - h2p) <= Math.PI) meanH /= 2;
    else if (meanH < TWO_PI) meanH = (meanH + TWO_PI) / 2;
    else meanH = (meanH - TWO_PI) / 2;
  }
  const T =
    1 -
    0.17 * Math.cos(meanH - 30 * RAD) +
    0.24 * Math.cos(2 * meanH) +
    0.32 * Math.cos(3 * meanH + 6 * RAD) -
    0.2 * Math.cos(4 * meanH - 63 * RAD);
  const dTheta = 30 * RAD * Math.exp(-(((meanH / RAD - 275) / 25) ** 2));
  const meanCp7 = meanCp ** 7;
  const RC = 2 * Math.sqrt(meanCp7 / (meanCp7 + POW_25_7));
  const SL = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2);
  const SC = 1 + 0.045 * meanCp;
  const SH = 1 + 0.015 * meanCp * T;
  const RT = -Math.sin(2 * dTheta) * RC;
  const lightness = dLp / SL;
  const chroma = dCp / SC;
  const hue = dHp / SH;
  return Math.sqrt(lightness * lightness + chroma * chroma + hue * hue + RT * chroma * hue);
}

/**
 * The CIEDE2000 difference of every pixel of two images of one size, as a
 * Float32Array of width * height values. Equal pixels cost nothing.
 */
export function deltaEMap(a, b) {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`The images are ${a.width}x${a.height} and ${b.width}x${b.height} px`);
  }
  const out = new Float32Array(a.width * a.height);
  const labA = new Float64Array(3);
  const labB = new Float64Array(3);
  const da = a.data;
  const db = b.data;
  for (let p = 0, i = 0; p < out.length; p++, i += 4) {
    if (da[i] === db[i] && da[i + 1] === db[i + 1] && da[i + 2] === db[i + 2]) continue;
    rgbToLab(da[i], da[i + 1], da[i + 2], labA);
    rgbToLab(db[i], db[i + 1], db[i + 2], labB);
    out[p] = deltaE00(labA[0], labA[1], labA[2], labB[0], labB[1], labB[2]);
  }
  return out;
}

// Black, violet, red, orange, yellow, white: readable on both light and dark.
const HEAT = [
  [0, [0, 0, 0]],
  [0.15, [60, 20, 120]],
  [0.4, [200, 40, 60]],
  [0.65, [250, 140, 20]],
  [0.85, [255, 230, 80]],
  [1, [255, 255, 255]],
];

/** An image of a difference map: black where the pixels are equal, white at `max` and above. */
export function heatImage(map, width, height, max = 40) {
  const data = new Uint8Array(width * height * 4);
  for (let p = 0; p < map.length; p++) {
    const t = Math.min(map[p] / max, 1);
    let k = 1;
    while (HEAT[k][0] < t) k++;
    const [t0, c0] = HEAT[k - 1];
    const [t1, c1] = HEAT[k];
    const u = (t - t0) / (t1 - t0);
    data[p * 4] = c0[0] + (c1[0] - c0[0]) * u;
    data[p * 4 + 1] = c0[1] + (c1[1] - c0[1]) * u;
    data[p * 4 + 2] = c0[2] + (c1[2] - c0[2]) * u;
    data[p * 4 + 3] = 255;
  }
  return { width, height, data };
}

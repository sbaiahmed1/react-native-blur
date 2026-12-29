// PNG files as { width, height, data } with RGBA bytes, plus the few image
// operations the harness needs.
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { PNG } from 'pngjs';

export function decodePng(buffer) {
  const png = PNG.sync.read(buffer);
  return { width: png.width, height: png.height, data: png.data };
}

export function readPng(file) {
  return decodePng(fs.readFileSync(file));
}

/** Encodes RGBA bytes as an RGB PNG, or RGBA with `alpha`. `level` is the deflate level, 9 for the smallest file. */
export function encodePng(image, { alpha = false, level = 6 } = {}) {
  const png = new PNG({ width: image.width, height: image.height });
  png.data = Buffer.from(image.data.buffer, image.data.byteOffset, image.data.length);
  return PNG.sync.write(png, {
    colorType: alpha ? 6 : 2,
    inputColorType: 6,
    inputHasAlpha: true,
    deflateLevel: level,
  });
}

export function writePng(file, image, options) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encodePng(image, options));
}

export function createImage(width, height) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width, height, data };
}

export function crop(image, left, top, width, height) {
  if (left < 0 || top < 0 || left + width > image.width || top + height > image.height) {
    throw new Error(`crop ${left},${top} ${width}x${height} is outside the ${image.width}x${image.height} image`);
  }
  const out = createImage(width, height);
  for (let y = 0; y < height; y++) {
    const from = ((top + y) * image.width + left) * 4;
    out.data.set(image.data.subarray(from, from + width * 4), y * width * 4);
  }
  return out;
}

/**
 * What a PNG says about its colour space: the name of its ICC profile, and
 * whether it has an sRGB, gAMA or cICP chunk. pngjs decodes the samples as
 * they are, so a capture that is not sRGB has to be converted by the caller.
 */
export function pngColorInfo(buffer) {
  const info = { icc: null, srgb: false, gama: null, cicp: null };
  let offset = 8;
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'iCCP') {
      const end = body.indexOf(0);
      info.icc = body.toString('latin1', 0, end);
      try {
        // The profile's description tag is clearer than the chunk's name,
        // which is often just "ICC Profile".
        const profile = inflateSync(body.subarray(end + 2));
        const text = profile.toString('latin1');
        if (/Display P3/i.test(text) || /D\0i\0s\0p\0l\0a\0y\0 \0P\x003/.test(text)) info.icc = 'Display P3';
        else if (/sRGB/i.test(text) || /s\0R\0G\0B/.test(text)) info.icc = 'sRGB';
      } catch {
        // Keep the chunk's own name.
      }
    } else if (type === 'sRGB') info.srgb = true;
    else if (type === 'gAMA') info.gama = body.readUInt32BE(0) / 100000;
    else if (type === 'cICP') info.cicp = [...body.subarray(0, 4)];
    else if (type === 'IDAT' || type === 'IEND') break;
    offset += 12 + length;
  }
  return info;
}

/** True when the samples of a PNG with this colour info are Display P3, not sRGB. */
export function isDisplayP3(info) {
  if (info.cicp) return info.cicp[0] === 12;
  return info.icc === 'Display P3';
}

const toLinear = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  toLinear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
const encode = (linear) => {
  const c = Math.min(Math.max(linear, 0), 1);
  return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
};

/** Converts Display P3 samples to sRGB in place, clipping what sRGB cannot show. */
export function displayP3ToSrgb(image) {
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const r = toLinear[data[i]];
    const g = toLinear[data[i + 1]];
    const b = toLinear[data[i + 2]];
    data[i] = encode(1.2249401 * r - 0.2249404 * g);
    data[i + 1] = encode(-0.0420569 * r + 1.0420571 * g);
    data[i + 2] = encode(-0.0196376 * r - 0.0786361 * g + 1.0982735 * b);
  }
  return image;
}

/** The share of pixels of two images of one size that differ by more than `tolerance` in a channel, and the largest difference. */
export function compare(a, b, tolerance = 0) {
  if (a.width !== b.width || a.height !== b.height) {
    return { share: 1, max: 255 };
  }
  let differing = 0;
  let max = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(
      Math.abs(a.data[i] - b.data[i]),
      Math.abs(a.data[i + 1] - b.data[i + 1]),
      Math.abs(a.data[i + 2] - b.data[i + 2])
    );
    if (d > max) max = d;
    if (d > tolerance) differing++;
  }
  return { share: differing / (a.width * a.height), max };
}

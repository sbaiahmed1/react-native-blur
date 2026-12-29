// Draws the calibration backdrops into example/assets/calibrate: six PNGs of
// 1170x1800 px, which the scene shows at 390x600 pt. Every pixel is computed
// here, so the iOS app and the web page show the same image.
// Usage: node calibrate/make-backdrops.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createImage, writePng } from './util/png.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '..', '..', '..', 'example', 'assets', 'calibrate');

const SCALE = 3;
const WIDTH = 390;
const HEIGHT = 600;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const hex = (value) => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** How much of a pixel a shape covers, from its signed distance in pt: an edge one pixel wide. */
const cover = (distance) => clamp(0.5 - distance * SCALE, 0, 1);
const circle = (x, y, cx, cy, r) => Math.hypot(x - cx, y - cy) - r;
function box(x, y, left, top, width, height, radius = 0) {
  const qx = Math.abs(x - (left + width / 2)) - (width / 2 - radius);
  const qy = Math.abs(y - (top + height / 2)) - (height / 2 - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}
const glow = (x, y, cx, cy, radius) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * radius * radius));
function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gradient(stops, t) {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [from, a] = stops[i - 1];
      const [to, b] = stops[i];
      return mix(a, b, clamp((t - from) / (to - from), 0, 1));
    }
  }
  return stops[stops.length - 1][1];
}

const BLACK = [0, 0, 0];
const WHITE = [255, 255, 255];

// A sunset with a sun, soft colour, diagonal stripes, stars and two cards:
// what glass over a photo or an illustration meets.
function photo() {
  const sky = [
    [0, hex('#1B1147')],
    [0.22, hex('#5A2A8C')],
    [0.42, hex('#C2407A')],
    [0.58, hex('#FFB347')],
    [0.585, hex('#24103F')],
    [1, hex('#150A2C')],
  ];
  const stripes = ['#19C2C9', '#FFFFFF', '#2A1670', '#FFC24A', '#E0457B'].map(hex);
  const next = random(7);
  const stars = Array.from({ length: 46 }, () => [next() * WIDTH, next() * 300, 0.7 + next() * 1.1]);
  const angle = (-14 * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const bars = Array.from({ length: 2 }, (_, card) =>
    Array.from({ length: 4 }, (_, row) => [
      32 + card * 188,
      500 + row * 16,
      row === 0 ? 96 : 60 + next() * 76,
      row === 0 ? 9 : 6,
    ])
  );
  return (x, y) => {
    let color = gradient(sky, y / HEIGHT);
    color = mix(color, hex('#19C2C9'), 0.6 * glow(x, y, 70, 110, 70));
    color = mix(color, hex('#34C759'), 0.55 * glow(x, y, 330, 440, 60));
    color = mix(color, hex('#FF3B30'), 0.5 * glow(x, y, 50, 400, 55));
    for (const [sx, sy, radius] of stars) {
      if (Math.abs(x - sx) < 3 && Math.abs(y - sy) < 3) {
        color = mix(color, WHITE, cover(circle(x, y, sx, sy, radius)));
      }
    }
    color = mix(color, hex('#FFE08A'), cover(circle(x, y, 292, 150, 58)));
    // Stripes across the lower half, turned by 14 degrees.
    const v = -(x - WIDTH / 2) * sin + (y - 330) * cos;
    stripes.forEach((stripe, index) => {
      const middle = index * 34 + 8;
      color = mix(color, stripe, cover(Math.abs(v - middle) - 9));
    });
    [hex('#FFF6E5'), hex('#1B0D3A')].forEach((card, index) => {
      color = mix(color, card, cover(box(x, y, 16 + index * 188, 484, 170, 100, 22)));
      const ink = index === 0 ? hex('#2A1700') : hex('#FFC24A');
      for (const [left, top, width, height] of bars[index]) {
        color = mix(color, ink, cover(box(x, y, left, top, width, height, 3)));
      }
    });
    return color;
  };
}

// Fine stripes above a 20 pt grid: a lens shows as bent lines.
function grid() {
  const cells = ['#FF9500', '#34C759', '#32ADE6', '#FFCC00'].map(hex);
  return (x, y) => {
    if (y < 200) {
      const left = x < 195;
      const upper = y < 100;
      const on = left
        ? Math.floor(x / (upper ? 2 : 1)) % 2 === 0
        : upper
          ? Math.floor(y / 2) % 2 === 0
          : Math.floor((x + y) / 3) % 2 === 0;
      return on ? BLACK : WHITE;
    }
    const gx = x % 20;
    const gy = (y - 200) % 20;
    if (gx < 2) return x % 100 < 2 ? hex('#E0202A') : hex('#111111');
    if (gy < 2) return (y - 200) % 100 < 2 ? hex('#1F5FE0') : hex('#111111');
    const i = Math.floor(x / 20);
    const j = Math.floor((y - 200) / 20);
    return (i * 5 + j * 3) % 13 === 0 ? cells[(i + j) % cells.length] : WHITE;
  };
}

// A light and a dark screen of a list app: cards, lines of text as bars, accents.
function screen(dark) {
  const background = hex(dark ? '#000000' : '#F2F2F7');
  const card = hex(dark ? '#1C1C1E' : '#FFFFFF');
  const title = hex(dark ? '#FFFFFF' : '#1C1C1E');
  const body = hex('#8E8E93');
  const faint = hex(dark ? '#48484A' : '#C7C7CC');
  const accents = (dark
    ? ['#0A84FF', '#FF375F', '#30D158', '#FFD60A']
    : ['#34C759', '#FF9500', '#5AC8FA', '#5856D6']
  ).map(hex);
  return (x, y) => {
    let color = background;
    if (dark) {
      color = mix(color, accents[0], 0.4 * glow(x, y, 310, 70, 90));
      color = mix(color, accents[1], 0.35 * glow(x, y, 50, 560, 90));
    }
    color = mix(color, title, cover(box(x, y, 16, 22, 176, 22, 5)));
    color = mix(color, body, cover(box(x, y, 16, 50, 110, 8, 3)));
    for (let k = 0; k < 4; k++) {
      const top = 72 + k * 130;
      if (y < top - 2 || y > top + 116) continue;
      color = mix(color, card, cover(box(x, y, 16, top, 358, 114, 16)));
      color = mix(color, accents[k], cover(circle(x, y, 54, top + 57, 22)));
      color = mix(color, title, cover(box(x, y, 92, top + 28, 170 - k * 18, 11, 3)));
      color = mix(color, body, cover(box(x, y, 92, top + 52, 232, 8, 3)));
      color = mix(color, body, cover(box(x, y, 92, top + 70, 148 + k * 14, 8, 3)));
      color = mix(color, faint, cover(box(x, y, 92, top + 88, 60, 6, 3)));
      color = mix(color, faint, cover(box(x, y, 346, top + 50, 12, 12, 6)));
    }
    return color;
  };
}

// Small high-contrast detail, dark on white above and white on dark below:
// lines of text as bars, checkers of 1, 2 and 4 pt, colour squares, hairlines
// one pixel wide and dots.
function detail() {
  const next = random(11);
  const rows = [];
  for (let row = 0; row < 15; row++) {
    const words = [];
    let x = 14;
    while (x < 360) {
      const width = 4 + Math.floor(next() * 22);
      if (x + width > 376) break;
      words.push([x, width]);
      x += width + (next() < 0.2 ? 9 : 3);
    }
    rows.push(words);
  }
  const colours = ['#FF3B30', '#34C759', '#007AFF', '#FFCC00', '#32ADE6', '#000000'].map(hex);
  const half = (x, y, ink, paper) => {
    if (y >= 14 && y < 149) {
      const row = Math.floor((y - 14) / 9);
      if (y - 14 - row * 9 < 3) {
        for (const [left, width] of rows[row]) {
          if (x >= left && x < left + width) return ink;
        }
      }
      return paper;
    }
    if (y >= 160 && y < 220) {
      for (const [left, size] of [[14, 1], [88, 2], [162, 4]]) {
        if (x >= left && x < left + 60) {
          return (Math.floor((x - left) / size) + Math.floor((y - 160) / size)) % 2 === 0 ? ink : paper;
        }
      }
      if (x >= 240 && x < 376) {
        const i = Math.floor((x - 240) / 8);
        const j = Math.floor((y - 160) / 8);
        if ((i + j) % 2 === 0) return colours[(i * 3 + j) % colours.length];
      }
      return paper;
    }
    if (y >= 232 && y < 288) {
      // One device pixel is a third of a pt.
      const px = Math.floor(x * SCALE);
      const py = Math.floor(y * SCALE);
      if (x >= 14 && x < 134) return (px - 14 * SCALE) % 9 === 0 ? ink : paper;
      if (x >= 148 && x < 268) return (py - 232 * SCALE) % 9 === 0 ? ink : paper;
      if (x >= 282 && x < 376) {
        const cx = 282 + Math.floor((x - 282) / 8) * 8 + 4;
        const cy = 232 + Math.floor((y - 232) / 8) * 8 + 4;
        return mix(paper, ink, cover(circle(x, y, cx, cy, 1.5)));
      }
    }
    return paper;
  };
  return (x, y) => (y < 300 ? half(x, y, hex('#000000'), WHITE) : half(x, y - 300, WHITE, hex('#0B0B0F')));
}

// One sharp vertical edge at x = 195 pt and one sharp horizontal edge at
// y = 300 pt, black against white, to recover a blur radius from.
function edges() {
  return (x, y) => (x < 195 === y < 300 ? BLACK : WHITE);
}

const BACKDROPS = {
  photo: photo(),
  grid: grid(),
  light: screen(false),
  dark: screen(true),
  detail: detail(),
  edges: edges(),
};

for (const [name, draw] of Object.entries(BACKDROPS)) {
  const image = createImage(WIDTH * SCALE, HEIGHT * SCALE);
  for (let py = 0; py < image.height; py++) {
    for (let px = 0; px < image.width; px++) {
      const color = draw((px + 0.5) / SCALE, (py + 0.5) / SCALE);
      const r = Math.round(color[0]);
      const g = Math.round(color[1]);
      const b = Math.round(color[2]);
      // The cropper finds the frame by its magenta, so no backdrop may hold any.
      if (r > 170 && g < 100 && b > 170) {
        throw new Error(`${name}: magenta at ${px},${py}`);
      }
      const i = (py * image.width + px) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
    }
  }
  const file = path.join(outDir, `${name}.png`);
  writePng(file, image, { level: 9 });
  console.log(path.relative(process.cwd(), file));
}

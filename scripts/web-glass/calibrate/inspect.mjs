// Looks closely at a capture: cuts a part out and enlarges it, or prints the
// colours along a line. Positions are in pt of the 390x600 scene.
//
//   node calibrate/inspect.mjs --in <capture.png> --rect <x,y,width,height> --out <file.png> [--zoom 4]
//   node calibrate/inspect.mjs --in <capture.png> --row <y> [--from <x>] [--to <x>]
//   node calibrate/inspect.mjs --in <capture.png> --col <x> [--from <y>] [--to <y>]
//
// With --against <other.png> the cut shows both captures side by side, and a
// line prints both colours.
import path from 'node:path';
import { createImage, crop, readPng, writePng } from './util/png.mjs';
import { SCALE, parseArgs } from './util/scenes.mjs';

const args = parseArgs(process.argv.slice(2));
if (!args.in || (!args.rect && args.row === undefined && args.col === undefined)) {
  console.error('Usage: node calibrate/inspect.mjs --in <capture.png> (--rect <x,y,width,height> --out <file.png> [--zoom 4] | --row <y> | --col <x>) [--from <pt>] [--to <pt>] [--against <other.png>]');
  process.exit(2);
}
const images = [readPng(args.in), ...(args.against ? [readPng(args.against)] : [])];

function enlarge(image, zoom) {
  const out = createImage(image.width * zoom, image.height * zoom);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const from = (Math.floor(y / zoom) * image.width + Math.floor(x / zoom)) * 4;
      out.data.set(image.data.subarray(from, from + 4), (y * out.width + x) * 4);
    }
  }
  return out;
}

if (args.rect) {
  if (!args.out) throw new Error('--rect needs --out');
  const [x, y, width, height] = args.rect.split(',').map(Number);
  const zoom = Number(args.zoom ?? 4);
  const cuts = images.map((image) => enlarge(crop(image, Math.round(x * SCALE), Math.round(y * SCALE), Math.round(width * SCALE), Math.round(height * SCALE)), zoom));
  const gap = cuts.length > 1 ? 8 : 0;
  const out = createImage(cuts.reduce((sum, cut) => sum + cut.width, 0) + gap * (cuts.length - 1), cuts[0].height);
  // A magenta gap between the two captures, a colour no scene holds.
  for (let i = 0; i < out.data.length; i += 4) out.data.set([255, 0, 255, 255], i);
  let left = 0;
  for (const cut of cuts) {
    for (let row = 0; row < cut.height; row++) {
      out.data.set(cut.data.subarray(row * cut.width * 4, (row + 1) * cut.width * 4), (row * out.width + left) * 4);
    }
    left += cut.width + gap;
  }
  writePng(path.resolve(args.out), out);
  console.log(`${args.out}: ${width}x${height} pt at ${x},${y}, ${zoom * SCALE} px per pt`);
} else {
  const along = args.row !== undefined ? 'row' : 'col';
  const fixed = Math.round(Number(args[along]) * SCALE);
  const limit = along === 'row' ? images[0].width : images[0].height;
  const from = Math.max(0, Math.round(Number(args.from ?? 0) * SCALE));
  const to = Math.min(limit, Math.round(Number(args.to ?? limit / SCALE) * SCALE));
  console.log(`${along === 'row' ? 'x' : 'y'} in pt, then R G B of each capture`);
  for (let k = from; k < to; k++) {
    const colours = images.map((image) => {
      const i = (along === 'row' ? fixed * image.width + k : k * image.width + fixed) * 4;
      return [...image.data.subarray(i, i + 3)].map((value) => String(value).padStart(3)).join(' ');
    });
    console.log(`${((k + 0.5) / SCALE).toFixed(2).padStart(7)}  ${colours.join('   ')}`);
  }
}

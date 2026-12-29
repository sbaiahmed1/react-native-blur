// Measures frame time while scrolling under three glass views, in Chrome and
// Firefox on this machine, and serves the same page for a phone.
//
//   node perf/run.mjs                 build from this checkout, measure, print a table, write JSON
//   node perf/run.mjs --src <path>    build from the library sources of another checkout
//   node perf/run.mjs --serve         build and serve the page on the local network, measure nothing
//   node perf/run.mjs --report <json> print the table of an earlier run again
//
// Options: --runs 5  --seconds 5  --browsers chrome-headless,firefox
//   (also chrome-headed)  --throttle 1,4  --modes none,before,lens-clear,lens-regular
//   --scroll js,gesture,smooth  --trace-runs 2  --window-position x,y
//   --copies 1,2,4 (the three views drawn that many times, to find the limit)
//   --out <file.json>  --port <n>  --no-gpu-util
import { chromium, firefox } from 'playwright';
import { PNG } from 'pngjs';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildPerf, ownRoot } from './build.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const lab = path.resolve(here, '..');
const run = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Options

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
if (flag('--help') || flag('-h')) {
  // The comment that opens this file is the manual.
  const source = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  console.log(source.slice(0, source.indexOf('\nimport ')).replace(/^\/\/ ?/gm, ''));
  process.exit(0);
}
const option = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : fallback;
};
const list = (name, fallback) => String(option(name, fallback)).split(',').filter(Boolean);

const options = {
  src: path.resolve(option('--src', ownRoot)),
  runs: Number(option('--runs', 5)),
  seconds: Number(option('--seconds', 5)),
  warmup: 0.5,
  speed: 1200,
  browsers: list('--browsers', 'chrome-headless,firefox'),
  throttle: list('--throttle', '1,4').map(Number),
  modes: list('--modes', 'none,before,lens-clear,lens-regular'),
  scroll: option('--scroll') ? list('--scroll') : null,
  traceRuns: Number(option('--trace-runs', 2)),
  copies: list('--copies', '1').map(Number),
  windowPosition: option('--window-position'),
  port: option('--port') ? Number(option('--port')) : null,
  gpuUtil: !flag('--no-gpu-util') && process.platform === 'darwin',
  serve: flag('--serve'),
};

const PHONE = { width: 390, height: 844, scale: 3 };
// What each browser can scroll with. gesture is a synthetic touch drag sent
// through the DevTools protocol, which only Chrome takes.
const SCROLLS = { chrome: ['js', 'gesture'], firefox: ['js', 'smooth'] };

const modeQuery = (mode) =>
  mode.startsWith('lens')
    ? `draw=lens&glassType=${mode.split('-')[1] ?? 'clear'}`
    : `draw=${mode}`;

// ---------------------------------------------------------------------------
// Serving the page

/** Serves one built page. Cross-origin isolated, which gives finer frame times. */
function serve(file, host, ports) {
  return new Promise((resolve, reject) => {
    const tryPort = (index) => {
      if (index >= ports.length) return reject(new Error(`no free port in ${ports.join(', ')}`));
      const server = http.createServer((request, response) => {
        if (new URL(request.url ?? '/', 'http://x').pathname !== '/') {
          response.writeHead(404).end('not found');
          return;
        }
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'cross-origin-opener-policy': 'same-origin',
          'cross-origin-embedder-policy': 'require-corp',
        });
        fs.createReadStream(file).pipe(response);
      });
      server.once('error', () => tryPort(index + 1));
      server.listen(ports[index], host, () => resolve({ server, port: ports[index] }));
    };
    tryPort(0);
  });
}

const ports = options.port
  ? [options.port]
  : [8841, 8842, 8843, 8844, 8845, 8846, 8847, 8848, 8849];

if (options.serve) {
  const built = await buildPerf({ src: options.src });
  const { port } = await serve(built.file, '0.0.0.0', ports);
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((address) => address && address.family === 'IPv4' && !address.internal)
    .map((address) => address.address);
  console.log(`The page is ${built.file}`);
  console.log(`built from ${built.source.path} at ${built.source.commit}${built.source.dirty ? ' with changes' : ''}.`);
  console.log('Open it on a phone on the same Wi-Fi:');
  for (const address of addresses) console.log(`  http://${address}:${port}/`);
  console.log(`On this machine: http://localhost:${port}/`);
  console.log('Ctrl-C stops the server.');
  await new Promise(() => {});
}

// ---------------------------------------------------------------------------
// Numbers

const round = (value, digits = 2) => Number(Number(value).toFixed(digits));

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return NaN;
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function quantile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return NaN;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

/** The median over runs with the lowest and highest run. */
function spread(values, digits = 2) {
  const real = values.filter((value) => Number.isFinite(value));
  if (real.length === 0) return null;
  return {
    median: round(median(real), digits),
    min: round(Math.min(...real), digits),
    max: round(Math.max(...real), digits),
  };
}

const show = (value, width = 0) => {
  if (value == null) return '-'.padStart(width);
  const text =
    value.min === value.max
      ? `${value.median}`
      : `${value.median} (${value.min}-${value.max})`;
  return text.padStart(width);
};

if (option('--report')) {
  const file = path.resolve(option('--report'));
  const earlier = JSON.parse(fs.readFileSync(file, 'utf8'));
  summarize(earlier);
  print(earlier, file);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// What the machine is doing besides the page

/** How busy the GPU is, for the whole machine, in percent. macOS only. */
async function gpuBusy() {
  try {
    const { stdout } = await run('ioreg', ['-r', '-d', '1', '-w', '0', '-c', 'IOAccelerator']);
    const match = /"Device Utilization %"=(\d+)/.exec(stdout);
    return match ? Number(match[1]) : null;
  } catch {
    return null;
  }
}

function watchGpu(inWindow = true) {
  // Without a window the frames reach no screen, and the figure says nothing.
  if (!options.gpuUtil || !inWindow) return { stop: async () => null };
  const samples = [];
  let stopped = false;
  const loop = (async () => {
    while (!stopped) {
      const value = await gpuBusy();
      if (value !== null) samples.push(value);
      await sleep(250);
    }
  })();
  return {
    stop: async () => {
      stopped = true;
      await loop;
      return samples.length ? round(samples.reduce((a, b) => a + b, 0) / samples.length, 1) : null;
    },
  };
}

/** CPU seconds used so far by a process and everything it started. */
function treeCpu(rootPid) {
  const out = execFileSync('ps', ['-axo', 'pid=,ppid=,time='], { encoding: 'utf8' });
  const children = new Map();
  const time = new Map();
  for (const row of out.trim().split('\n')) {
    const [pid, ppid, cpu] = row.trim().split(/\s+/);
    // [[dd-]hh:]mm:ss.ss
    const parts = String(cpu).replace('-', ':').split(':').map(Number);
    const seconds = parts.reduce((total, part) => total * 60 + part, 0);
    time.set(pid, seconds);
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  let total = 0;
  const queue = [String(rootPid)];
  while (queue.length) {
    const pid = queue.pop();
    total += time.get(pid) ?? 0;
    queue.push(...(children.get(pid) ?? []));
  }
  return total;
}

/** The browser this script just started: a direct child of this process. */
function childPid(pattern) {
  const out = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' });
  for (const row of out.trim().split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(row);
    if (match && Number(match[2]) === process.pid && pattern.test(match[3])) return Number(match[1]);
  }
  return null;
}

// ---------------------------------------------------------------------------
// Chrome traces

const TRACE_CATEGORIES = ['toplevel', 'benchmark', 'viz', '__metadata'];

async function trace(session, work) {
  const events = [];
  const collect = (chunk) => events.push(...chunk.value);
  session.on('Tracing.dataCollected', collect);
  const complete = new Promise((resolve) => session.once('Tracing.tracingComplete', resolve));
  await session.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: TRACE_CATEGORIES },
  });
  const result = await work();
  await session.send('Tracing.end');
  await complete;
  session.off('Tracing.dataCollected', collect);
  return { result, events };
}

/**
 * Reads from a trace what the frame times cannot show: the CPU time each
 * thread of the pipeline spent per frame, how long the display compositor took
 * to draw and hand over a frame, and how many frames Chrome itself counts as
 * shown or dropped. Event names as Chrome 159 writes them.
 */
function readTrace(events) {
  const processes = new Map();
  const threads = new Map();
  for (const event of events) {
    if (event.ph !== 'M') continue;
    if (event.name === 'process_name') processes.set(event.pid, event.args.name);
    if (event.name === 'thread_name') threads.set(`${event.pid}:${event.tid}`, event.args.name);
  }
  // The page's renderer is the one that reports the most frames.
  const reporters = new Map();
  for (const event of events) {
    if (event.name === 'PipelineReporter' && event.ph === 'b' && processes.get(event.pid) === 'Renderer') {
      reporters.set(event.pid, (reporters.get(event.pid) ?? 0) + 1);
    }
  }
  const page = [...reporters.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

  const states = {};
  // Which thread Chrome says scrolled each frame: none (a script moved the
  // content), the compositor's or the main one.
  const scrolledOn = {};
  for (const event of events) {
    if (event.name !== 'PipelineReporter' || event.ph !== 'b' || event.pid !== page) continue;
    const state = event.args?.frame_reporter?.state ?? 'unknown';
    states[state] = (states[state] ?? 0) + 1;
    const scroll = String(event.args?.frame_reporter?.scroll_state ?? 'unknown').replace('SCROLL_', '').toLowerCase();
    scrolledOn[scroll] = (scrolledOn[scroll] ?? 0) + 1;
  }
  const presented = states.STATE_PRESENTED_ALL ?? 0;

  const group = (event) => {
    const process = processes.get(event.pid);
    const thread = threads.get(`${event.pid}:${event.tid}`) ?? '';
    if (event.pid === page) {
      if (thread === 'CrRendererMain') return 'rendererMain';
      if (thread === 'Compositor') return 'rendererCompositor';
      if (/TileWorker|ThreadPool/.test(thread)) return 'rendererWorkers';
      return null;
    }
    if (process === 'GPU Process') {
      if (thread === 'VizCompositorThread') return 'vizCompositor';
      if (thread === 'CrGpuMain') return 'gpuMain';
      if (/ThreadPool|Worker|Compositor/.test(thread)) return 'gpuOther';
    }
    return null;
  };
  const cpu = { rendererMain: 0, rendererCompositor: 0, rendererWorkers: 0, vizCompositor: 0, gpuMain: 0, gpuOther: 0 };
  const wall = { drawAndSwap: [], swapBuffers: [] };
  for (const event of events) {
    if (event.ph !== 'X') continue;
    if (event.name === 'ThreadControllerImpl::RunTask' || event.name === 'ThreadPool_RunTask') {
      const key = group(event);
      if (key) cpu[key] += (event.tdur ?? 0) / 1000;
    } else if (processes.get(event.pid) === 'GPU Process') {
      if (event.name === 'Display::DrawAndSwap') wall.drawAndSwap.push((event.dur ?? 0) / 1000);
      if (event.name === 'SkiaOutputSurfaceImplOnGpu::SwapBuffers') wall.swapBuffers.push((event.dur ?? 0) / 1000);
    }
  }
  const frames = Math.max(presented, 1);
  const perFrame = Object.fromEntries(Object.entries(cpu).map(([key, value]) => [key, round(value / frames, 3)]));
  return {
    states,
    scrolledOn,
    presented,
    dropped: states.STATE_DROPPED ?? 0,
    // CPU ms per shown frame, per thread.
    cpuMsPerFrame: perFrame,
    pipelineCpuMsPerFrame: round(Object.values(cpu).reduce((a, b) => a + b, 0) / frames, 3),
    // Wall ms of the display compositor's draw, and of the GPU thread's swap.
    drawAndSwapMs: { median: round(median(wall.drawAndSwap), 3), p95: round(quantile(wall.drawAndSwap, 0.95), 3) },
    swapBuffersMs: { median: round(median(wall.swapBuffers), 3), p95: round(quantile(wall.swapBuffers, 0.95), 3) },
  };
}

// ---------------------------------------------------------------------------
// Pictures: proof that the glass is drawn where the numbers were taken

function glassDifference(a, b, rects, scale) {
  let changed = 0;
  let total = 0;
  for (const { rect } of rects) {
    const [left, top, width, height] = rect.map((value) => Math.round(value * scale));
    for (let y = Math.max(top, 0); y < Math.min(top + height, a.height); y++) {
      for (let x = Math.max(left, 0); x < Math.min(left + width, a.width); x++) {
        const index = (y * a.width + x) * 4;
        const difference =
          Math.abs(a.data[index] - b.data[index]) +
          Math.abs(a.data[index + 1] - b.data[index + 1]) +
          Math.abs(a.data[index + 2] - b.data[index + 2]);
        total += 1;
        if (difference > 48) changed += 1;
      }
    }
  }
  return total ? round((100 * changed) / total, 1) : 0;
}

// ---------------------------------------------------------------------------
// Running

const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outFile = path.resolve(option('--out', path.join(lab, 'dist', 'perf-results', `${stamp}.json`)));
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rnblur-perf-'));
const shotsDir = path.join(path.dirname(outFile), `${path.basename(outFile, '.json')}-shots`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });

const built = await buildPerf({ src: options.src, out: path.join(workDir, 'page') });
const { server, port } = await serve(built.file, '127.0.0.1', ports);
const base = `http://localhost:${port}/`;
console.log(`Page built from ${built.source.path} at ${built.source.commit}${built.source.dirty ? ' with changes' : ''}, served on ${base}`);

const results = {
  startedAt: startedAt.toISOString(),
  source: built.source,
  options,
  machine: {
    cpu: os.cpus()[0]?.model,
    cores: os.cpus().length,
    platform: `${os.platform()} ${os.release()}`,
    node: process.version,
  },
  thresholds: 'over16_7 and over33_3 count a frame that is more than 10% over the budget; strictOver* have no slack',
  browsers: [],
  runs: [],
  traces: [],
  summary: [],
};
const save = () => fs.writeFileSync(outFile, JSON.stringify(results));

const pageUrl = (mode, copies = 1) =>
  `${base}?${modeQuery(mode)}&bare=1&seconds=${options.seconds}&warmup=${options.warmup}&speed=${options.speed}&copies=${copies}`;

/** The modes in the order of this repetition: each one starts a mode later. */
const rotated = (repetition) =>
  options.modes.map((_, index) => options.modes[(index + repetition) % options.modes.length]);

const strip = (stats) => {
  const { config: _config, ...rest } = stats;
  return rest;
};

let done = 0;
const report = (entry) => {
  done += 1;
  const s = entry.stats;
  const cpu = entry.cpu
    ? ` · cpu/frame ${Object.entries(entry.cpu.msPerFrame).map(([key, value]) => `${key} ${value}`).join(' ')}`
    : '';
  console.log(
    `  [${done}] ${entry.config} ${entry.throttle}x ${entry.copies > 1 ? `${entry.copies} copies ` : ''}${entry.mode} ${entry.scroll} #${entry.repetition + 1}: ` +
      `${s.frames} frames, median ${s.median}, p95 ${s.p95}, p99 ${s.p99}, max ${s.max} ms, missed ${round(s.missed * 100, 1)}%, drew ${s.drawn}${cpu}`
  );
};

const tooShort = (viewport) =>
  `the window shows ${viewport.height} px of height, not ${PHONE.height}: a taller viewport would put the tab bar off the screen`;

async function chromeConfig(headless) {
  const config = headless ? 'chrome-headless' : 'chrome-headed';
  const args = [];
  if (!headless && options.windowPosition) args.push(`--window-position=${options.windowPosition}`);
  const browser = await chromium.launch({ channel: 'chrome', headless, args });
  const session = await browser.newBrowserCDPSession();
  const system = await session.send('SystemInfo.getInfo');
  // A window must show the whole viewport, or the tab bar is not drawn. A
  // window without the phone emulation tells how tall the browser's own bars
  // are and how tall a window can be on this screen.
  let real = null;
  if (!headless) {
    const plain = await browser.newContext({ viewport: null });
    const probe = await plain.newPage();
    await probe.goto('about:blank');
    real = await probe.evaluate(() => ({
      bars: window.outerHeight - window.innerHeight,
      available: window.screen.availHeight,
    }));
    await plain.close();
  }
  // One tab for the whole configuration, so its window opens once.
  const context = await browser.newContext({
    viewport: { width: PHONE.width, height: PHONE.height },
    deviceScaleFactor: PHONE.scale,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');

  const viewport = { ...PHONE };
  if (real) {
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    const resize = async (height) => {
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { height } }).catch(() => {});
      await sleep(300);
      return (await cdp.send('Browser.getWindowForTarget')).bounds.height;
    };
    const tallest = await resize(Math.min(PHONE.height + real.bars, real.available));
    viewport.height = Math.min(PHONE.height, tallest - real.bars);
    // Playwright sizes the window again with the viewport, a little short.
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    viewport.shown = (await resize(viewport.height + real.bars)) - real.bars;
  }

  const scrolls = (options.scroll ?? SCROLLS.chrome).filter((kind) => kind !== 'smooth' || options.scroll);
  const info = {
    config,
    version: `Chrome ${browser.version()}`,
    headless,
    viewport,
    gpu: system.gpu.devices.map((device) => device.deviceString).join('; '),
    gpuFeatures: system.gpu.featureStatus,
    userAgent: null,
    proof: null,
    notes: viewport.height < PHONE.height ? [tooShort(viewport)] : [],
  };
  results.browsers.push(info);

  const processCpu = async () => {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo');
    return new Map(processInfo.map((process) => [`${process.type}:${process.id}`, process.cpuTime]));
  };
  const open = async (mode, throttle, copies = 1) => {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    await page.goto(pageUrl(mode, copies));
    await page.evaluate(() => window.__perfReady);
  };
  const scrollOnce = async (kind) => {
    if (kind !== 'gesture') return page.evaluate((scroll) => window.__perfRun({ scroll }), kind);
    // A touch drag at a steady speed, as a finger would scroll: the page only
    // records. The drag outlasts the recording.
    const recording = page.evaluate(() => window.__perfRun({ scroll: 'hand' }));
    const drag = cdp
      .send('Input.synthesizeScrollGesture', {
        x: Math.round(viewport.width / 2),
        y: Math.round(viewport.height * 0.72),
        yDistance: -Math.round(options.speed * (options.warmup + options.seconds + 0.6)),
        speed: options.speed,
        gestureSourceType: 'touch',
        preventFling: true,
      })
      .catch(() => {});
    const result = await recording;
    return Object.assign(result, { drag });
  };

  // Pictures of every mode at the same scroll position.
  fs.mkdirSync(shotsDir, { recursive: true });
  const shots = {};
  let rects = [];
  for (const mode of options.modes) {
    await open(mode, 1);
    info.userAgent = await page.evaluate(() => navigator.userAgent);
    await page.evaluate(() => window.__perfScrollTo(700));
    await page.waitForTimeout(400);
    rects = await page.evaluate(() => window.__perfGlass());
    const file = path.join(shotsDir, `${config}-${mode}.png`);
    shots[mode] = PNG.sync.read(await page.screenshot({ path: file }));
  }
  if (shots.none) {
    info.proof = { what: 'percent of the pixels inside the three glass views that differ', shots: shotsDir };
    for (const mode of options.modes) {
      if (mode !== 'none') info.proof[`${mode} vs none`] = glassDifference(shots[mode], shots.none, rects, viewport.scale);
      if (mode.startsWith('lens') && shots.before) {
        info.proof[`${mode} vs before`] = glassDifference(shots[mode], shots.before, rects, viewport.scale);
      }
    }
    console.log(`${config}: glass pixels that differ: ${JSON.stringify({ ...info.proof, what: undefined, shots: undefined })}`);
  }

  for (let repetition = 0; repetition < options.runs; repetition++) {
    for (const [copies, throttle] of options.copies.flatMap((count) => options.throttle.map((rate) => [count, rate]))) {
      for (const mode of rotated(repetition)) {
        for (const kind of scrolls) {
          await open(mode, throttle, copies);
          const metrics = async () =>
            Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((metric) => [metric.name, metric.value]));
          const gpu = watchGpu(!headless);
          const [cpuBefore, mainBefore, wallBefore] = [await processCpu(), await metrics(), performance.now()];
          const stats = await scrollOnce(kind);
          const [wallAfter, cpuAfter, mainAfter] = [performance.now(), await processCpu(), await metrics()];
          const gpuBusyPercent = await gpu.stop();
          await stats.drag;
          delete stats.drag;
          const wallMs = wallAfter - wallBefore;
          const frames = wallMs / stats.refreshMs;
          const byType = {};
          for (const [key, value] of cpuAfter) {
            const type = key.split(':')[0];
            byType[type] = (byType[type] ?? 0) + (value - (cpuBefore.get(key) ?? 0));
          }
          const perFrame = (seconds) => round(((seconds ?? 0) * 1000) / frames, 3);
          const entry = {
            config,
            throttle,
            copies,
            mode,
            scroll: kind,
            repetition,
            stats: strip(stats),
            cpu: {
              wallMs: round(wallMs, 0),
              // CPU ms per frame of a whole process, all its threads. Chrome
              // slows the main thread by keeping it busy, so under throttling
              // the renderer's CPU time says nothing.
              msPerFrame: {
                gpuProcess: perFrame(byType.GPU),
                ...(throttle === 1 ? { renderer: perFrame(byType.renderer) } : {}),
              },
              // The renderer's main thread alone: all tasks, and script in them.
              mainMsPerFrame: {
                tasks: perFrame(mainAfter.TaskDuration - mainBefore.TaskDuration),
                script: perFrame(mainAfter.ScriptDuration - mainBefore.ScriptDuration),
                layout: perFrame(mainAfter.LayoutDuration - mainBefore.LayoutDuration),
                style: perFrame(mainAfter.RecalcStyleDuration - mainBefore.RecalcStyleDuration),
              },
            },
            gpuBusyPercent,
          };
          results.runs.push(entry);
          report(entry);
          save();
        }
      }
    }
  }

  // Traced runs, kept apart: tracing costs time of its own.
  for (let repetition = 0; repetition < options.traceRuns; repetition++) {
    for (const copies of options.copies) {
      for (const mode of rotated(repetition)) {
        for (const kind of scrolls) {
          await open(mode, 1, copies);
          const { result, events } = await trace(session, () => scrollOnce(kind));
          await result.drag;
          const read = readTrace(events);
          results.traces.push({ config, copies, mode, scroll: kind, repetition, frames: result.frames, p95: result.p95, ...read });
          console.log(
            `  trace ${config} ${copies > 1 ? `${copies} copies ` : ''}${mode} ${kind} #${repetition + 1}: shown ${read.presented}, dropped ${read.dropped}, ` +
              `cpu/frame ${JSON.stringify(read.cpuMsPerFrame)}, draw+swap ${read.drawAndSwapMs.median} ms, scrolled on ${JSON.stringify(read.scrolledOn)}`
          );
          save();
        }
      }
    }
  }
  await browser.close();
}

async function firefoxConfig() {
  const config = 'firefox-headed';
  // Firefox cannot write to the real ~/Library from a sandbox.
  // Kept between runs: Firefox leaves folders in it that a sandbox will not
  // let this script remove.
  const home = path.join(os.tmpdir(), 'rnblur-perf-firefox-home');
  fs.mkdirSync(path.join(home, 'Library'), { recursive: true });
  // In a window: a picture Playwright takes of Firefox never shows a
  // backdrop-filter, so only a window proves that it is drawn.
  const browser = await firefox.launch({
    headless: false,
    env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home },
    // Frame times to 0.02 ms instead of 1 ms.
    firefoxUserPrefs: { 'privacy.reduceTimerPrecision': false },
  });
  const rootPid = childPid(/firefox|nightly/i);
  const context = await browser.newContext({
    viewport: { width: PHONE.width, height: PHONE.height },
    deviceScaleFactor: PHONE.scale,
  });
  const page = await context.newPage();
  await page.goto('about:blank');
  // The window as the screen let it be, less the browser's own bars.
  const shown = await page.evaluate(() => window.outerHeight - (window.mozInnerScreenY - window.screenY));
  const viewport = { ...PHONE, height: Math.min(PHONE.height, Math.floor(shown)) };
  if (viewport.height < PHONE.height) await page.setViewportSize({ width: viewport.width, height: viewport.height });
  const scrolls = (options.scroll ?? SCROLLS.firefox).filter((kind) => kind !== 'gesture');
  const info = {
    config,
    version: `Firefox ${browser.version()}`,
    headless: false,
    viewport,
    gpu: null,
    userAgent: null,
    proof: null,
    notes: ['no pixel proof: a picture Playwright takes of Firefox never shows a backdrop-filter, though the window draws it'],
  };
  if (viewport.height < PHONE.height) info.notes.push(tooShort(viewport));
  results.browsers.push(info);

  for (let repetition = 0; repetition < options.runs; repetition++) {
    for (const copies of options.copies) {
      for (const mode of rotated(repetition)) {
        for (const kind of scrolls) {
          await page.goto(pageUrl(mode, copies));
          await page.evaluate(() => window.__perfReady);
          const env = await page.evaluate(() => window.__perf.env);
          info.userAgent = env.userAgent;
          info.gpu = env.gpu;
          const gpu = watchGpu();
          const [cpuBefore, wallBefore] = [rootPid ? treeCpu(rootPid) : null, performance.now()];
          const stats = await page.evaluate((scroll) => window.__perfRun({ scroll }), kind);
          const [wallAfter, cpuAfter] = [performance.now(), rootPid ? treeCpu(rootPid) : null];
          const gpuBusyPercent = await gpu.stop();
          const wallMs = wallAfter - wallBefore;
          const entry = {
            config,
            throttle: 1,
            copies,
            mode,
            scroll: kind,
            repetition,
            stats: strip(stats),
            cpu:
              cpuBefore === null
                ? null
                : {
                    wallMs: round(wallMs, 0),
                    // Every Firefox process together: ps tells no more.
                    msPerFrame: { allProcesses: round(((cpuAfter - cpuBefore) * 1000) / (wallMs / stats.refreshMs), 3) },
                  },
            gpuBusyPercent,
          };
          results.runs.push(entry);
          report(entry);
          save();
        }
      }
    }
  }
  await browser.close();
}

// ---------------------------------------------------------------------------
// The table

function summarize(results) {
  // The screen's frame interval, from the runs of a browser that kept up. A
  // run that never keeps up cannot tell it, and would count no frame missed.
  const screenMs = new Map();
  for (const config of new Set(results.runs.map((entry) => entry.config))) {
    const intervals = results.runs
      .filter((entry) => entry.config === config && entry.stats.refreshMs > 0)
      .map((entry) => entry.stats.refreshMs);
    const shortest = Math.min(...intervals);
    screenMs.set(config, median(intervals.filter((interval) => interval <= shortest * 1.2)));
  }
  const missedShare = (entry) => {
    const limit = 1.5 * screenMs.get(entry.config);
    const deltas = entry.stats.deltas ?? [];
    return deltas.length ? (100 * deltas.filter((delta) => delta > limit).length) / deltas.length : NaN;
  };
  const groups = new Map();
  for (const entry of results.runs) {
    const key = [entry.config, entry.throttle, entry.copies ?? 1, entry.scroll, entry.mode].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const rows = [];
  for (const [key, entries] of groups) {
    const [config, throttle, copies, scroll, mode] = key.split('|');
    const of = (pick, digits) => spread(entries.map(pick), digits);
    rows.push({
      config,
      throttle: Number(throttle),
      copies: Number(copies),
      scroll,
      mode,
      runs: entries.length,
      drew: [...new Set(entries.map((entry) => entry.stats.drawn))].join('/'),
      hz: round(1000 / screenMs.get(config), 0),
      frames: of((entry) => entry.stats.frames, 0),
      mean: of((entry) => entry.stats.mean),
      median: of((entry) => entry.stats.median),
      p95: of((entry) => entry.stats.p95),
      p99: of((entry) => entry.stats.p99),
      max: of((entry) => entry.stats.max),
      over16_7: of((entry) => entry.stats.over16_7 * 100, 1),
      over33_3: of((entry) => entry.stats.over33_3 * 100, 1),
      // Frames longer than 1.5 screen intervals: missed at least one refresh.
      missed: of(missedShare, 1),
      gpuProcessCpu: of((entry) => entry.cpu?.msPerFrame.gpuProcess, 2),
      rendererCpu: of((entry) => entry.cpu?.msPerFrame.renderer, 2),
      mainThreadCpu: of((entry) => entry.cpu?.mainMsPerFrame?.tasks, 2),
      allProcessesCpu: of((entry) => entry.cpu?.msPerFrame.allProcesses, 2),
      gpuBusyPercent: of((entry) => entry.gpuBusyPercent, 0),
      interrupted: entries.filter((entry) => entry.stats.interrupted).length,
    });
  }
  const traces = new Map();
  for (const entry of results.traces) {
    const key = [entry.config, entry.copies ?? 1, entry.scroll ?? 'js', entry.mode].join('|');
    if (!traces.has(key)) traces.set(key, []);
    traces.get(key).push(entry);
  }
  const traceRows = [];
  for (const [key, entries] of traces) {
    const [config, copies, scroll, mode] = key.split('|');
    const of = (pick, digits = 2) => spread(entries.map(pick), digits);
    const scrolledOn = {};
    for (const entry of entries) {
      for (const [thread, count] of Object.entries(entry.scrolledOn ?? {})) scrolledOn[thread] = (scrolledOn[thread] ?? 0) + count;
    }
    traceRows.push({
      config,
      copies: Number(copies),
      scroll,
      mode,
      runs: entries.length,
      // The thread most frames were scrolled on, as Chrome reports it.
      scrolledOn: Object.entries(scrolledOn).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '-',
      shown: of((entry) => entry.presented, 0),
      dropped: of((entry) => entry.dropped, 0),
      rendererMain: of((entry) => entry.cpuMsPerFrame.rendererMain),
      rendererCompositor: of((entry) => entry.cpuMsPerFrame.rendererCompositor),
      rendererWorkers: of((entry) => entry.cpuMsPerFrame.rendererWorkers),
      vizCompositor: of((entry) => entry.cpuMsPerFrame.vizCompositor),
      gpuMain: of((entry) => entry.cpuMsPerFrame.gpuMain),
      pipeline: of((entry) => entry.pipelineCpuMsPerFrame),
      drawAndSwapMedian: of((entry) => entry.drawAndSwapMs.median),
      drawAndSwapP95: of((entry) => entry.drawAndSwapMs.p95),
      swapBuffersMedian: of((entry) => entry.swapBuffersMs.median),
    });
  }
  results.summary = { frameTimes: rows, traces: traceRows };
}

function table(head, rows) {
  const widths = head.map((title, column) => Math.max(title.length, ...rows.map((cells) => String(cells[column]).length)));
  const line = (cells) => cells.map((cell, column) => String(cell).padEnd(widths[column])).join('  ').trimEnd();
  console.log(line(head));
  for (const cells of rows) console.log(line(cells));
}

function sections(rows, keys) {
  const grouped = new Map();
  for (const row of rows) {
    const key = keys.map((name) => row[name]).join('|');
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return [...grouped.values()];
}

function print(results, file) {
  const { frameTimes, traces } = results.summary;
  const gpuUtil = results.options.gpuUtil;
  const describe = (row) => {
    const browser = results.browsers.find((entry) => entry.config === row.config);
    const view = browser.viewport;
    return (
      `${browser.version}, ${browser.headless ? 'headless' : 'in a window'}, ${view.width}x${view.height} at ${view.scale}x` +
      `${row.copies > 1 ? `, the three views drawn ${row.copies} times` : ''}, ${row.scroll} scroll`
    );
  };
  console.log('\nFrame time in ms while scrolling: the median run (lowest-highest run).');
  for (const rows of sections(frameTimes, ['config', 'throttle', 'copies', 'scroll'])) {
    const first = rows[0];
    const browser = results.browsers.find((entry) => entry.config === first.config);
    const chrome = first.config.startsWith('chrome');
    const gpu = gpuUtil && !browser.headless;
    console.log(
      `\n${describe(first)}, CPU ${first.throttle}x${first.throttle > 1 ? ' slower (main thread only)' : ''}, ` +
        `${first.runs} runs of ${results.options.seconds} s, screen ${first.hz} Hz`
    );
    table(
      ['mode', 'drew', 'frames', 'mean', 'median', 'p95', 'p99', '>16.7ms %', '>33.3ms %', 'missed %']
        .concat(chrome ? ['GPU proc CPU/f', 'renderer CPU/f', 'main CPU/f'] : ['all procs CPU/f'])
        .concat(gpu ? ['GPU busy %'] : []),
      rows.map((row) =>
        [row.mode, row.drew, show(row.frames), show(row.mean), show(row.median), show(row.p95), show(row.p99), show(row.over16_7), show(row.over33_3), show(row.missed)]
          .concat(chrome ? [show(row.gpuProcessCpu), show(row.rendererCpu), show(row.mainThreadCpu)] : [show(row.allProcessesCpu)])
          .concat(gpu ? [show(row.gpuBusyPercent)] : [])
      )
    );
    for (const note of browser.notes) console.log(`  note: ${note}`);
    if (rows.some((row) => row.interrupted)) console.log('  note: a run was interrupted (the tab was hidden)');
  }
  if (traces.length) {
    console.log('\nFrom Chrome traces at CPU 1x: CPU ms per shown frame on each thread of the pipeline, and the wall ms of the display compositor\'s draw.');
    for (const rows of sections(traces, ['config', 'copies', 'scroll'])) {
      console.log(`\n${describe(rows[0])}, ${rows[0].runs} traced runs`);
      table(
        ['mode', 'scrolled on', 'shown', 'dropped', 'main', 'compositor', 'raster', 'viz', 'GPU main', 'all five', 'draw+swap', 'draw+swap p95'],
        rows.map((row) => [
          row.mode, row.scrolledOn, show(row.shown), show(row.dropped), show(row.rendererMain), show(row.rendererCompositor),
          show(row.rendererWorkers), show(row.vizCompositor), show(row.gpuMain), show(row.pipeline), show(row.drawAndSwapMedian), show(row.drawAndSwapP95),
        ])
      );
    }
  }
  console.log(`\nEvery run and every frame delta: ${file}`);
}

let failed = false;
try {
  for (const name of options.browsers) {
    if (name === 'chrome-headless') await chromeConfig(true);
    else if (name === 'chrome-headed') await chromeConfig(false);
    else if (name === 'firefox' || name === 'firefox-headed') await firefoxConfig();
    else throw new Error(`unknown browser ${name}`);
  }
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  summarize(results);
  save();
  print(results, outFile);
  server.close();
  try {
    // A browser may still be writing as it quits.
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    console.error(`could not remove ${workDir}`);
  }
}
process.exit(failed ? 1 : 0);

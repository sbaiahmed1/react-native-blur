// The scrolling page of the frame time check: phone-wide headers, each with
// rows that scroll under one ProgressiveBlurView. The page scrolls itself and
// reports how long the frames took (see perf.mjs).
import { createRoot } from 'react-dom/client';
import { ProgressiveBlurView } from '@sbaiahmed1/react-native-blur';
import type { ProgressiveBlurFadeCurve } from '@sbaiahmed1/react-native-blur';

const params = new URLSearchParams(location.search);
const amount = Number(params.get('amount') ?? 20);
const curve = (params.get('curve') ?? 'easeIn') as ProgressiveBlurFadeCurve;
/** How many headers to draw, to load the compositor until frames take longer. */
const copies = Number(params.get('copies') ?? 1);
const frames = Number(params.get('frames') ?? 240);
/** 0 leaves the blur views out: what the page costs without them. */
const blur = params.get('blur') !== '0';

const WIDTH = 390;
const HEIGHT = 260;
const COLUMNS = 8;
const COLOURS = [
  '#f97316',
  '#0ea5e9',
  '#22c55e',
  '#e11d48',
  '#a855f7',
  '#facc15',
];

/** One phone-wide header: rows that scroll under a ProgressiveBlurView. */
function Cell() {
  return (
    <div
      style={{
        position: 'relative',
        width: WIDTH,
        height: HEIGHT,
        overflow: 'hidden',
      }}
    >
      <div className="rows" style={{ willChange: 'transform' }}>
        {Array.from({ length: 16 }, (_, row) => (
          <div
            key={row}
            style={{
              height: 56,
              margin: '8px 12px',
              borderRadius: 12,
              background: COLOURS[row % COLOURS.length],
              color: '#111',
              font: '600 16px system-ui',
              display: 'flex',
              alignItems: 'center',
              paddingLeft: 16,
            }}
          >
            Row {row + 1} of the list under the blur
          </div>
        ))}
      </div>
      {blur && (
        <ProgressiveBlurView
          blurAmount={amount}
          fadeCurve={curve}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: WIDTH,
            height: HEIGHT,
          }}
        />
      )}
    </div>
  );
}

function Page() {
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        width: WIDTH * Math.min(copies, COLUMNS),
      }}
    >
      {Array.from({ length: copies }, (_, copy) => (
        <Cell key={copy} />
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);

// Scroll the rows 7 px a frame once the page has settled, and time the frames.
setTimeout(() => {
  const lists = [...document.querySelectorAll<HTMLElement>('.rows')];
  const layers = document.querySelectorAll('[style*="backdrop-filter"]').length;
  const times: number[] = [];
  let last = performance.now();
  let offset = 0;
  const step = (now: number) => {
    times.push(now - last);
    last = now;
    offset = (offset + 7) % 760;
    for (const list of lists) list.style.transform = `translateY(${-offset}px)`;
    if (times.length < frames) requestAnimationFrame(step);
    else {
      // The first frames warm the compositor up.
      const kept = times.slice(20).sort((a, b) => a - b);
      (window as { __perf?: unknown }).__perf = {
        layers,
        mean: kept.reduce((sum, time) => sum + time, 0) / kept.length,
        median: kept[kept.length >> 1],
        p95: kept[Math.floor(kept.length * 0.95)],
      };
    }
  };
  requestAnimationFrame((now) => {
    last = now;
    requestAnimationFrame(step);
  });
}, 600);

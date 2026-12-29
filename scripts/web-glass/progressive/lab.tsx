// The progressive blur lab page: one blur over an edge target, with coloured
// markers around it so a screenshot can be mapped back to CSS px. The scene
// comes from the query string (see scene.mjs).
import { createRoot } from 'react-dom/client';
import { ProgressiveBlurView } from '@sbaiahmed1/react-native-blur';
import type {
  BlurType,
  ProgressiveBlurDirection,
  ProgressiveBlurFadeCurve,
} from '@sbaiahmed1/react-native-blur';
// The build points library-src at the library's src folder.
import * as webBlurUtils from 'library-src/webBlurUtils';
import {
  BITS,
  DARK,
  ENGINES_FOUND,
  LIGHT,
  MARGIN,
  MARKER,
  bitCentre,
  parseScene,
} from './scene.mjs';

interface StackLayer {
  /** Backdrop blur radius in px. */
  r: number;
  /** CSS mask-image, or nothing for an unmasked layer. */
  m?: string;
}

const scene = parseScene(location.search);
// The scene id, then the engine the library found, as bits for the markers.
// A copy of the library from before it told the engines apart reads as the first.
const find = (webBlurUtils as Record<string, unknown>)[
  ['progressive', 'Engine'].join('')
];
const engine =
  typeof find === 'function' ? (find as () => string)() : undefined;
const code =
  scene.id | (Math.max(0, ENGINES_FOUND.indexOf(engine ?? '')) << BITS);
const horizontal =
  scene.direction === 'blurredLeftToClearRight' ||
  scene.direction === 'blurredRightToClearLeft';
// The fade runs along `along`. The edge of the target runs the same way, so
// each line across it sees one blur strength.
const width = horizontal ? scene.along : scene.across;
const height = horizontal ? scene.across : scene.along;

const fill = {
  position: 'absolute',
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
} as const;

function Target() {
  const dark = { position: 'absolute', background: DARK } as const;
  // border: a dark band along the top of the view, to see what a blur reads past the view's border.
  if (scene.mode === 'border') {
    return (
      <div style={{ ...fill, background: LIGHT }}>
        <div
          style={{ ...dark, left: 0, top: 0, right: 0, height: scene.band }}
        />
      </div>
    );
  }
  return (
    <div style={{ ...fill, background: LIGHT }}>
      {horizontal ? (
        <div
          style={{ ...dark, left: 0, top: 0, right: 0, height: height / 2 }}
        />
      ) : (
        <div
          style={{ ...dark, left: 0, top: 0, bottom: 0, width: width / 2 }}
        />
      )}
    </div>
  );
}

function Blur() {
  if (scene.mode === 'none') return null;
  if (scene.mode !== 'progressive') {
    const layers: StackLayer[] =
      scene.mode === 'stack'
        ? scene.layers
        : [{ r: scene.sigma, m: scene.mask }];
    return (
      <div style={{ ...fill, overflow: 'hidden' }}>
        {layers.map((layer, index) => {
          const filter = scene.filter ?? `blur(${layer.r}px)`;
          return (
            <div
              key={index}
              style={{
                ...fill,
                pointerEvents: 'none',
                ...(scene.fill
                  ? { background: scene.fill }
                  : { backdropFilter: filter, WebkitBackdropFilter: filter }),
                maskImage: layer.m,
                WebkitMaskImage: layer.m,
              }}
            />
          );
        })}
      </div>
    );
  }
  return (
    <ProgressiveBlurView
      blurType={scene.type as BlurType}
      blurAmount={scene.amount}
      direction={scene.direction as ProgressiveBlurDirection}
      startOffset={scene.offset}
      fadeCurve={scene.curve as ProgressiveBlurFadeCurve}
      style={fill}
    />
  );
}

function Marker({
  x,
  y,
  color,
  size = MARKER,
}: {
  x: number;
  y: number;
  color: string;
  size?: number;
}) {
  return (
    <div
      style={{
        position: 'absolute',
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
        background: color,
      }}
    />
  );
}

function Stage() {
  const m = MARGIN / 2;
  return (
    <div
      id="stage"
      style={{
        position: 'relative',
        width: width + 2 * MARGIN,
        height: height + 2 * MARGIN,
        background: '#808080',
      }}
    >
      <Marker x={m} y={m} color="#ff00ff" />
      <Marker x={width + MARGIN + m} y={m} color="#00ffff" />
      <Marker x={m} y={height + MARGIN + m} color="#ffff00" />
      <Marker x={width + MARGIN + m} y={height + MARGIN + m} color="#00ff00" />
      {Array.from({ length: BITS + 2 }, (_, bit) => (
        <Marker
          key={bit}
          x={bitCentre(bit)}
          y={m}
          size={MARKER * 0.75}
          color={(code >> bit) & 1 ? '#0000ff' : '#ff0000'}
        />
      ))}
      <div
        id="view"
        style={{
          position: 'absolute',
          left: MARGIN,
          top: MARGIN,
          width,
          height,
        }}
      >
        <Target />
        <Blur />
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Stage />);

// Two frames after the first paint, so the filters have drawn before a screenshot.
requestAnimationFrame(() =>
  requestAnimationFrame(() => {
    (window as { __ready?: boolean }).__ready = true;
    document.title = `ready ${scene.id}`;
  })
);

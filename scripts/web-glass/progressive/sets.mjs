// The scenes each run measures.
import { SIGMA_PER_AMOUNT } from './ios-curve.mjs';
import { DEFAULTS } from './scene.mjs';

/** Wide enough for 4 sigma of flat target on each side of the edge. */
export const acrossFor = (sigma) =>
  Math.min(1920, Math.max(480, Math.ceil((8 * sigma) / 32) * 32));

const progressive = (props) => ({
  mode: 'progressive',
  across: acrossFor(SIGMA_PER_AMOUNT * props.amount),
  ...props,
});

const TOP = 'blurredTopClearBottom';

export const SETS = {
  // One backdrop-filter of a known radius: what the method itself gets wrong.
  validate: [2, 5, 10, 20, 40, 80, 96, 160, 200].map((sigma) => ({
    mode: 'plain',
    sigma,
    across: acrossFor(sigma),
    along: 240,
  })),
  // How stacked layers compound, and what a half-transparent layer reads as.
  compound: [
    [10, 10],
    [10, 20],
    [20, 10],
    [5, 40],
    [40, 5],
    [40, 40],
  ]
    .map(([a, b]) => ({
      mode: 'stack',
      layers: [{ r: a }, { r: b }],
      across: acrossFor(Math.hypot(a, b)),
      along: 240,
    }))
    .concat(
      [10, 40].flatMap((sigma) =>
        [0.25, 0.5, 0.75].map((alpha) => ({
          mode: 'plain',
          sigma,
          mask: `linear-gradient(rgba(0, 0, 0, ${alpha}), rgba(0, 0, 0, ${alpha}))`,
          across: acrossFor(sigma),
          along: 240,
        }))
      )
    ),
  // The view itself: both curves at four amounts, then other directions and a start offset.
  view: [
    ...['easeIn', 'smooth'].flatMap((curve) =>
      [10, 20, 48, 80].map((amount) =>
        progressive({ amount, curve, direction: TOP })
      )
    ),
    ...['easeIn', 'smooth'].flatMap((curve) => [
      progressive({ amount: 20, curve, direction: 'blurredLeftToClearRight' }),
      progressive({
        amount: 20,
        curve,
        direction: 'blurredBottomClearTop',
        offset: 0.3,
      }),
      progressive({
        amount: 20,
        curve,
        direction: 'blurredCenterClearTopAndBottom',
      }),
      progressive({
        amount: 20,
        curve,
        direction: 'blurredTopAndBottomClearCenter',
        offset: 0.1,
      }),
    ]),
    progressive({
      amount: 80,
      curve: 'easeIn',
      direction: 'blurredRightToClearLeft',
      offset: 0.3,
    }),
    progressive({ amount: 100, curve: 'easeIn', direction: TOP }),
  ],
  // The same view at other fade lengths: the stack mixes rows over a distance set by sigma in px.
  lengths: ['easeIn', 'smooth'].flatMap((curve) =>
    [
      [10, 120],
      [20, 200],
      [20, 800],
      [48, 200],
      [48, 800],
    ].map(([amount, along]) =>
      progressive({ amount, curve, direction: TOP, along })
    )
  ),
  // Past amount 48 at 2 image px per CSS px, where what Chrome and Firefox do
  // with a blur depends on its radius in device px. The view is 7 sigma
  // across, so the stage fits a Firefox window on a 1512 pt screen.
  strong: ['easeIn', 'smooth'].flatMap((curve) =>
    [56, 64, 80, 100].map((amount) =>
      progressive({
        amount,
        curve,
        direction: TOP,
        scale: 2,
        across: Math.ceil((7 * SIGMA_PER_AMOUNT * amount) / 32) * 32,
      })
    )
  ),
};

/** The scenes of a set, each with its own id. */
export function scenesOf(name) {
  const scenes = SETS[name];
  if (!scenes)
    throw new Error(`no set named ${name}: ${Object.keys(SETS).join(', ')}`);
  return scenes.map((scene, index) => ({
    ...DEFAULTS,
    ...scene,
    id: index + 1,
  }));
}

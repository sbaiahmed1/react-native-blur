import type { PropRow } from './types';

export const progressiveBlurViewProps: PropRow[] = [
  {
    name: 'blurType',
    type: 'BlurType',
    default: "'regular'",
    description:
      'Sets the material whose tint the view draws, at full strength where the blur is strongest and fading out with the blur. The tint fades in as `blurAmount` goes from 0 to 10. `regular`, `prominent` and the `system*Material` types without a `Light` or `Dark` suffix follow Dark Mode.',
  },
  {
    name: 'blurAmount',
    type: 'number',
    default: '20',
    description:
      'Sets the blur radius in points at the most blurred part of the gradient. Android 12 and later and web blur about as strongly as iOS at the same value, up to 48. Android 11 and earlier blur less at most amounts.',
  },
  {
    name: 'downsampleFactor',
    type: 'number',
    default: '8',
    platform: ['Android'],
    description: 'Sets how much the backdrop is scaled down before it is blurred on Android 11 and earlier (1-16). Lower values keep edges behind the blur from stepping, at a CPU and memory cost that grows with the square of the reduction. Set it once and do not animate it, since each new value allocates the blur memory again. Android 12 and later ignore it.',
  },
  {
    name: 'direction',
    type: "'blurredTopClearBottom' | 'blurredBottomClearTop' | 'blurredCenterClearTopAndBottom' | 'blurredLeftToClearRight' | 'blurredRightToClearLeft' | 'blurredTopAndBottomClearCenter'",
    default: "'blurredTopClearBottom'",
    description: 'Sets which edge is blurred and which is clear.',
  },
  {
    name: 'startOffset',
    type: 'number',
    default: '0.0',
    description:
      'Sets how much of the view is fully blurred, from 0 to 1. For the edge directions it widens the blur from the blurred edge, so 0 gives the longest fade. For the center direction it moves the fade in from both edges, up to 0.3. For the top and bottom direction it sets the fully blurred band at each edge, up to 0.3.',
  },
  {
    name: 'fadeCurve',
    type: "'easeIn' | 'smooth'",
    default: "'easeIn'",
    description:
      "Sets how the blur strength changes across the fade. `'easeIn'` stays light for most of the fade and gets strong close to the fully blurred part. `'smooth'` starts and ends gently and is at half strength in the middle, so a short fade or a small `blurAmount` still looks soft. Android 11 and earlier apply it to the tint only.",
  },
  {
    name: 'androidFallback',
    type: 'ColorValue',
    default: 'undefined',
    platform: ['Android'],
    description: 'Sets a color to draw instead of the blur and its tint wherever Android does not blur the view itself. That saves the work of the library blur. It fades out as the tint does, and is not drawn when `blurAmount` is 0. Without it, the library blur stays.',
  },
  {
    name: 'reducedTransparencyFallbackColor',
    type: 'string',
    default: "'#FFFFFF'",
    platform: ['iOS'],
    description: 'Sets the color shown in place of the blur when the "Reduce Transparency" accessibility setting is on. It is not shown when `blurAmount` is 0.',
  },
  {
    name: 'overlayColor',
    type: 'ColorValue',
    default: 'undefined',
    description: 'Sets a color drawn over the whole view, above the blur and below the children.',
  },
  { name: 'style', type: 'StyleProp<ViewStyle>', default: 'undefined', description: 'Sets the style of the blur view, like the style of any `View`.' },
  { name: 'children', type: 'React.ReactNode', default: 'undefined', description: 'Renders above the effect, inside the blur view.' },
];

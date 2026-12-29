import type { PropRow } from './types';

export const blurViewProps: PropRow[] = [
  {
    name: 'blurType',
    type: 'BlurType',
    default: "'xlight'",
    description:
      'Sets the material to draw: the blur, saturation and tint of the iOS blur style of the same name. `regular`, `prominent` and the `system*Material` types without a `Light` or `Dark` suffix follow Dark Mode.',
  },
  {
    name: 'blurAmount',
    type: 'number',
    default: '10',
    description: 'Sets how much of the `blurType` material draws, from 0 for none to 100 for the whole material.',
  },
  {
    name: 'downsampleFactor',
    type: 'number',
    default: '8',
    platform: ['Android'],
    description: 'Sets how much the backdrop is scaled down before it is blurred on Android 11 and earlier (1-16). Lower values keep edges behind the blur from stepping, at a CPU and memory cost that grows with the square of the reduction. Set it once and do not animate it, since each new value allocates the blur memory again. Android 12 and later ignore it.',
  },
  {
    name: 'ignoreSafeArea',
    type: 'boolean',
    default: 'true',
    platform: ['iOS'],
    description: 'Lets the blur extend under every safe area edge.',
  },
  {
    name: 'androidFallback',
    type: 'ColorValue',
    default: 'undefined',
    platform: ['Android'],
    description: 'Sets a color to draw instead of the blur and its tint wherever Android does not blur the view itself. That saves the work of the library blur. It is not drawn when `blurAmount` is 0. Without it, the library blur stays.',
  },
  {
    name: 'reducedTransparencyFallbackColor',
    type: 'ColorValue',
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

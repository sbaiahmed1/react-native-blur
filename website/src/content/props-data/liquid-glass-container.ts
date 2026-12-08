import type { PropRow } from './types';

export const liquidGlassContainerProps: PropRow[] = [
  {
    name: 'spacing',
    type: 'number',
    default: '0',
    platform: ['iOS 26+'],
    description: 'Sets how close two glass views must be, in points, to merge into one shape on iOS 26.',
  },
  { name: 'style', type: 'StyleProp<ViewStyle>', default: 'undefined', description: 'Sets the style of the glass container, like the style of any `View`.' },
  {
    name: 'children',
    type: 'React.ReactNode',
    default: 'undefined',
    description: 'Renders inside the container. `LiquidGlassView` children merge when they come close.',
  },
];

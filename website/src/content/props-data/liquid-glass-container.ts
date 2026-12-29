import type { PropRow } from './types';

export const liquidGlassContainerProps: PropRow[] = [
  {
    name: 'spacing',
    type: 'number',
    default: '0',
    platform: ['iOS 26+', 'Web'],
    description:
      'Sets how close two glass views must come to merge into one shape, in points. They start to stretch toward each other when the gap between them is under about 0.7 of it. With 0, nothing merges.',
  },
  { name: 'style', type: 'StyleProp<ViewStyle>', default: 'undefined', description: 'Sets the style of the glass container, like the style of any `View`.' },
  {
    name: 'children',
    type: 'React.ReactNode',
    default: 'undefined',
    description: 'Renders inside the container. `LiquidGlassView` children merge when they come close.',
  },
];

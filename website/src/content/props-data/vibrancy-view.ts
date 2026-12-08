import type { PropRow } from './types';

export const vibrancyViewProps: PropRow[] = [
  { name: 'blurType', type: 'BlurType', default: "'xlight'", description: 'Sets the material of the blur and the vibrancy drawn over it.' },
  { name: 'blurAmount', type: 'number', default: '10', description: 'Sets how much of the material draws, from 0 to 100.' },
  { name: 'style', type: 'StyleProp<ViewStyle>', default: 'undefined', description: 'Sets the style of the vibrancy view, like the style of any `View`.' },
  { name: 'children', type: 'React.ReactNode', default: 'undefined', description: 'Renders above the effect, inside the vibrancy view.' },
];

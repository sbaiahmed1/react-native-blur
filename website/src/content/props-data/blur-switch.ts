import type { PropRow } from './types';

export const blurSwitchProps: PropRow[] = [
  { name: 'value', type: 'boolean', default: 'false', description: 'Sets whether the switch is on. Update it in `onValueChange` to accept a toggle, or the switch goes back to this value.' },
  {
    name: 'onValueChange',
    type: '(value: boolean) => void',
    default: 'undefined',
    description: 'Called when the user toggles the switch, with the new value.',
  },
  {
    name: 'blurAmount',
    type: 'number',
    default: '10',
    platform: ['Android'],
    description: 'Sets how strongly the track is blurred, from 0 to 100. Only Android draws a blurred track.',
  },
  {
    name: 'blurRounds',
    type: 'number',
    default: '5',
    platform: ['Android'],
    description: 'Sets how many blur passes the track gets, from 1 to 15. More passes look smoother.',
  },
  {
    name: 'thumbColor',
    type: 'ColorValue',
    default: "'#FFFFFF'",
    platform: ['iOS', 'Web'],
    description: 'Sets the color of the thumb.',
  },
  {
    name: 'trackColor',
    type: '{ false?: ColorValue; true?: ColorValue }',
    default: "{ false: '#E5E5EA', true: '#34C759' }",
    description: 'Sets the track colors. Android uses only `true` and works out the off shade from it, and takes string colors as `#RGB`, `#RGBA`, `#RRGGBB` or `#RRGGBBAA`.',
  },
  {
    name: 'disabled',
    type: 'boolean',
    default: 'false',
    description: 'Stops the switch from changing and keeps its current value.',
  },
  { name: 'style', type: 'StyleProp<ViewStyle>', default: 'undefined', description: 'Sets the style of the switch view, like the style of any `View`.' },
];

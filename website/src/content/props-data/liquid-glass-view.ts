import type { PropRow } from './types';

export const liquidGlassViewProps: PropRow[] = [
  {
    name: 'glassType',
    type: "GlassType ('clear' | 'regular')",
    default: "'clear'",
    platform: ['iOS 26+', 'Android 13+'],
    description: 'Sets the kind of glass: `clear` or `regular`.',
  },
  {
    name: 'glassTintColor',
    type: 'ColorValue',
    default: "'transparent'",
    platform: ['iOS 26+', 'Android 13+'],
    description: 'Sets the tint of the glass, as `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` or a color name. Where the view draws its blur fallback, it tints the blur instead.',
  },
  {
    name: 'glassOpacity',
    type: 'number',
    default: '1.0',
    platform: ['iOS 26+', 'Android 13+'],
    description: 'Sets the opacity of the glass, from 0 to 1. It also scales the tint of the blur fallback.',
  },
  {
    name: 'isInteractive',
    type: 'boolean',
    default: 'true',
    platform: ['iOS 26+', 'Android 13+'],
    description: 'Makes the glass react to touch: the system response on iOS 26 and a scale on press on Android 13. The blur fallback ignores it.',
  },
  {
    name: 'ignoreSafeArea',
    type: 'boolean',
    default: 'true',
    platform: ['iOS'],
    description: 'Lets the glass extend under every safe area edge.',
  },
  {
    name: 'androidFallback',
    type: 'ColorValue',
    default: 'undefined',
    platform: ['Android'],
    description: 'Sets a color to draw instead of the glass and its tint wherever Android does not blur the view itself. That saves the work of the library blur. Without it, the library blur stays.',
  },
  {
    name: 'reducedTransparencyFallbackColor',
    type: 'string',
    default: "'#FFFFFF'",
    platform: ['iOS'],
    description: 'Sets the color shown instead of the glass when Reduce Transparency is on, also in the blur fallback before iOS 26.',
  },
  { name: 'style', type: 'StyleProp<ViewStyle>', default: 'undefined', description: 'Sets the style of the glass view, like the style of any `View`.' },
  { name: 'children', type: 'React.ReactNode', default: 'undefined', description: 'Renders above the effect, inside the glass view.' },
];

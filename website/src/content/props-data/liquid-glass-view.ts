import type { PropRow } from './types';

export const liquidGlassViewProps: PropRow[] = [
  {
    name: 'glassType',
    type: 'GlassType',
    default: "'clear'",
    platform: ['iOS 26+', 'Android 13+', 'Web'],
    description:
      'Sets the kind of glass: `clear` or `regular`. The blur fallback ignores it.',
  },
  {
    name: 'glassTintColor',
    type: 'ColorValue',
    default: "'transparent'",
    platform: ['iOS 26+', 'Android 13+', 'Web'],
    description:
      'Sets the tint of the glass, as `#RGB`, `#RGBA`, `#RRGGBB`, `#RRGGBBAA` or a color name. The web takes any CSS color string. Where the view draws its blur fallback, it tints the blur instead.',
  },
  {
    name: 'glassOpacity',
    type: 'number',
    default: '1.0',
    platform: ['iOS 26+', 'Android 13+', 'Web'],
    description:
      'Sets how strongly the tint colors the glass, from 0 to 1, by multiplying the alpha of `glassTintColor`. In the blur fallback it scales a tint given as a hex color; any other color is drawn as it is.',
  },
  {
    name: 'isInteractive',
    type: 'boolean',
    default: 'true',
    platform: ['iOS 26+', 'Android 13+', 'Web'],
    description:
      'Makes the glass react to touch: the system response on iOS 26, a scale on press on Android 13, and a scale with a light under the pointer on the web. The blur fallback ignores it.',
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
    description:
      'Sets a color to draw instead of the glass and its tint wherever Android does not blur the view itself. That saves the work of the library blur. Without it, the library blur stays.',
  },
  {
    name: 'reducedTransparencyFallbackColor',
    type: 'ColorValue',
    default: "'#FFFFFF'",
    platform: ['iOS'],
    description:
      'Sets the color shown instead of the glass when Reduce Transparency is on, also in the blur fallback before iOS 26.',
  },
  {
    name: 'style',
    type: 'StyleProp<ViewStyle>',
    default: 'undefined',
    description:
      'Sets the style of the glass view, like the style of any `View`.',
  },
  {
    name: 'children',
    type: 'React.ReactNode',
    default: 'undefined',
    description: 'Renders above the effect, inside the glass view.',
  },
];

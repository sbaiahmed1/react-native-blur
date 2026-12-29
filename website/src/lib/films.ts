import { withBase } from './paths';

export type FilmId = 'blur' | 'progressive' | 'vibrancy' | 'glass' | 'container';

export type Clip = { src: string; poster: string; os: string; technique: string };

export type FilmEntry = {
  id: FilmId;
  component: string;
  label: string;
  docsSlug: string;
  ios: Clip;
  android: Clip | null;
  androidNote?: string;
  /** What Android draws for an iOS-only component, shown on its docs page only. */
  androidFallback?: Clip;
  /** One line per platform for the docs page's "How it draws" list. */
  draws: { ios: string; android: string; web: string };
};

function clip(id: FilmId, platform: 'ios' | 'android', technique: string): Clip {
  return {
    src: withBase(`/media/film/${id}-${platform}.mp4`),
    poster: withBase(`/media/film/${id}-${platform}.jpg`),
    os: platform === 'ios' ? 'iOS 27.2' : 'Android 17',
    technique,
  };
}

/** The five components in picker order, with the clips recorded from the example app. */
export const FILMS: FilmEntry[] = [
  {
    id: 'blur',
    component: 'BlurView',
    label: 'Blur',
    docsSlug: 'blur-view',
    ios: clip('blur', 'ios', 'UIVisualEffectView'),
    android: clip('blur', 'android', 'GPU blur'),
    draws: {
      ios: 'Draws a UIVisualEffectView.',
      android: 'Blurs on the GPU on Android 12 and later, and with QmBlurView on Android 7.0 to 11.',
      web: 'Draws a CSS backdrop-filter.',
    },
  },
  {
    id: 'progressive',
    component: 'ProgressiveBlurView',
    label: 'Progressive',
    docsSlug: 'progressive-blur-view',
    ios: clip('progressive', 'ios', 'Variable blur filter'),
    android: clip('progressive', 'android', 'GPU blur'),
    draws: {
      ios: 'Draws a variable blur filter.',
      android: 'Blurs on the GPU on Android 12 and later, and with QmBlurView on Android 7.0 to 11.',
      web: 'Stacks backdrop-filter layers, each masked to a band.',
    },
  },
  {
    id: 'vibrancy',
    component: 'VibrancyView',
    label: 'Vibrancy',
    docsSlug: 'vibrancy-view',
    ios: clip('vibrancy', 'ios', 'UIVibrancyEffect'),
    android: null,
    androidNote: 'VibrancyView is iOS only. On Android it draws a BlurView of the same type.',
    androidFallback: clip('vibrancy', 'android', 'A BlurView'),
    draws: {
      ios: 'Draws UIVibrancyEffect over a UIVisualEffectView.',
      android: 'A BlurView of the same type, without vibrancy.',
      web: 'A BlurView of the same type, without vibrancy.',
    },
  },
  {
    id: 'glass',
    component: 'LiquidGlassView',
    label: 'Glass',
    docsSlug: 'liquid-glass-view',
    ios: clip('glass', 'ios', 'UIGlassEffect'),
    android: clip('glass', 'android', 'AGSL shader glass'),
    draws: {
      ios: 'Draws UIGlassEffect on iOS 26, and a blur on earlier versions.',
      android: 'Draws a shader on Android 13 and later, and a blur on earlier versions.',
      web: "Bends what is behind the view with an SVG filter, and draws a blur in a browser that can't.",
    },
  },
  {
    id: 'container',
    component: 'LiquidGlassContainer',
    label: 'Container',
    docsSlug: 'liquid-glass-container',
    ios: clip('container', 'ios', 'UIGlassContainerEffect'),
    android: null,
    androidNote: 'Glass merges on iOS and the web. On Android each LiquidGlassView draws its own glass.',
    androidFallback: clip('container', 'android', 'No merging'),
    draws: {
      ios: 'Merges nearby glass with UIGlassContainerEffect on iOS 26.',
      android: 'Renders a plain View, and each LiquidGlassView draws its own glass.',
      web: 'Merges nearby glass into one shape wherever LiquidGlassView draws glass.',
    },
  },
];

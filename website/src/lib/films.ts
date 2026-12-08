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
    android: clip('blur', 'android', 'Our GPU blur'),
  },
  {
    id: 'progressive',
    component: 'ProgressiveBlurView',
    label: 'Progressive',
    docsSlug: 'progressive-blur-view',
    ios: clip('progressive', 'ios', 'Variable blur filter'),
    android: clip('progressive', 'android', 'Our GPU blur'),
  },
  {
    id: 'vibrancy',
    component: 'VibrancyView',
    label: 'Vibrancy',
    docsSlug: 'vibrancy-view',
    ios: clip('vibrancy', 'ios', 'UIVibrancyEffect'),
    android: null,
    androidNote: 'VibrancyView is iOS only. On Android it draws a BlurView of the same type.',
  },
  {
    id: 'glass',
    component: 'LiquidGlassView',
    label: 'Glass',
    docsSlug: 'liquid-glass-view',
    ios: clip('glass', 'ios', 'UIGlassEffect'),
    android: clip('glass', 'android', 'AGSL shader glass'),
  },
  {
    id: 'container',
    component: 'LiquidGlassContainer',
    label: 'Container',
    docsSlug: 'liquid-glass-container',
    ios: clip('container', 'ios', 'UIGlassContainerEffect'),
    android: null,
    androidNote: 'Merging is iOS only. On Android each LiquidGlassView draws its own glass.',
  },
];

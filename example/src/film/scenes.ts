import type { ComponentType } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { ContainerDemo } from '@/screens/glass/container-demo';

import type { FilmSceneId } from './ids';
import { BlurFilm } from './scenes/blur-film';
import { GlassFilm } from './scenes/glass-film';
import { ProgressiveFilm } from './scenes/progressive-film';
import { VibrancyFilm } from './scenes/vibrancy-film';

export type FilmSceneProps = { phase: SharedValue<number> };

export const FILM_SCENES: Record<
  FilmSceneId,
  { title: string; Component: ComponentType<FilmSceneProps> }
> = {
  blur: { title: 'BlurView', Component: BlurFilm },
  progressive: { title: 'ProgressiveBlurView', Component: ProgressiveFilm },
  vibrancy: { title: 'VibrancyView', Component: VibrancyFilm },
  glass: { title: 'LiquidGlassView', Component: GlassFilm },
  container: { title: 'LiquidGlassContainer', Component: ContainerDemo },
};

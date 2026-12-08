import type { ComponentType } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { HeaderOverlay } from '@/screens/progressive/header-overlay';
import { NowPlaying } from '@/screens/blur/now-playing';
import { VibrancySection } from '@/screens/blur/vibrancy-section';
import { MapHero } from '@/screens/glass/map-hero';
import { ContainerDemo } from '@/screens/glass/container-demo';

import type { FilmSceneId } from './ids';

export type FilmSceneProps = { phase: SharedValue<number> };

export const FILM_SCENES: Record<
  FilmSceneId,
  { title: string; Component: ComponentType<FilmSceneProps> }
> = {
  blur: { title: 'BlurView', Component: NowPlaying },
  progressive: { title: 'ProgressiveBlurView', Component: HeaderOverlay },
  vibrancy: { title: 'VibrancyView', Component: VibrancySection },
  glass: { title: 'LiquidGlassView', Component: MapHero },
  container: { title: 'LiquidGlassContainer', Component: ContainerDemo },
};

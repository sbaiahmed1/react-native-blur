import { MapHero } from '@/screens/glass/map-hero';

import type { FilmSceneProps } from '../scenes';

/** LiquidGlassView: the map's glass controls over a map that pans. */
export function GlassFilm({ phase }: FilmSceneProps) {
  return <MapHero pan={phase} fullScreen />;
}

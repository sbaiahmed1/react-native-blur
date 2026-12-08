import { MapHero } from '@/screens/glass/map-hero';

import { FilmField } from '../film-field';
import type { FilmSceneProps } from '../scenes';

/** LiquidGlassView: the map's glass controls over the turning iris, so the glass bends bright color on both platforms. */
export function GlassFilm({ phase }: FilmSceneProps) {
  return <MapHero fullScreen backdrop={<FilmField phase={phase} />} />;
}

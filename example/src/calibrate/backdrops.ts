import type { BackdropSources } from './CalibrateScene';

/**
 * The bundled backdrops as Metro gives them. The files are 1170x1800 px and
 * the scene shows them at 390x600 pt, one image pixel per screen pixel at 3x.
 * `scripts/web-glass/calibrate/make-backdrops.mjs` draws them.
 */
export const BACKDROPS: BackdropSources = {
  photo: require('@/assets/calibrate/photo.png'),
  grid: require('@/assets/calibrate/grid.png'),
  light: require('@/assets/calibrate/light.png'),
  dark: require('@/assets/calibrate/dark.png'),
  detail: require('@/assets/calibrate/detail.png'),
  edges: require('@/assets/calibrate/edges.png'),
};

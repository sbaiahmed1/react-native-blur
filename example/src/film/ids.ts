/** One film per component, in the order the website's picker shows them. */
export const FILM_SCENE_IDS = [
  'blur',
  'progressive',
  'vibrancy',
  'glass',
  'container',
] as const;

export type FilmSceneId = (typeof FILM_SCENE_IDS)[number];

export function isFilmSceneId(value: unknown): value is FilmSceneId {
  return (
    typeof value === 'string' &&
    (FILM_SCENE_IDS as readonly string[]).includes(value)
  );
}

/** The pages the static web export writes, one per film. */
export function filmStaticParams(): { scene: FilmSceneId }[] {
  return FILM_SCENE_IDS.map((scene) => ({ scene }));
}

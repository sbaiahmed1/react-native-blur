import { FILM_SCENE_IDS, filmStaticParams, isFilmSceneId } from '../ids';

test('the five film scenes, one per component', () => {
  expect([...FILM_SCENE_IDS].sort()).toEqual([
    'blur',
    'container',
    'glass',
    'progressive',
    'vibrancy',
  ]);
});

test('every film scene has a static page', () => {
  expect(filmStaticParams()).toEqual(
    FILM_SCENE_IDS.map((scene) => ({ scene }))
  );
});

test('only the five ids are film scenes', () => {
  expect(isFilmSceneId('blur')).toBe(true);
  expect(isFilmSceneId('nope')).toBe(false);
  expect(isFilmSceneId(undefined)).toBe(false);
  expect(isFilmSceneId(['blur'])).toBe(false);
});

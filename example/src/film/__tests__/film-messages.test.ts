import { playingFromMessage } from '../film-messages';

test('reads play and pause from the docs stage', () => {
  expect(playingFromMessage({ type: 'rnb-film', playing: false })).toBe(false);
  expect(playingFromMessage({ type: 'rnb-film', playing: true })).toBe(true);
});

test('ignores every other message', () => {
  for (const data of [
    null,
    'pause',
    { type: 'other', playing: false },
    { type: 'rnb-film' },
  ]) {
    expect(playingFromMessage(data)).toBeNull();
  }
});

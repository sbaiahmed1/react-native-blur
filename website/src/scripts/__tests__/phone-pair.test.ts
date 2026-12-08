import { describe, expect, test, vi } from 'vitest';

import { pauseWhenReduced, playVideo, resyncTarget } from '../phone-pair';

test('a follower within the tolerance stays where it is', () => {
  expect(resyncTarget(3.0, 3.02, 6)).toBeNull();
});

test('a follower that drifted seeks to the leader', () => {
  expect(resyncTarget(3.0, 3.4, 6)).toBe(3.0);
  expect(resyncTarget(3.0, 2.5, 6)).toBe(3.0);
});

test('the loop wrap does not count as drift', () => {
  expect(resyncTarget(0.01, 5.99, 6)).toBeNull();
  expect(resyncTarget(5.99, 0.01, 6)).toBeNull();
});

function motionQuery(matches: boolean) {
  const listeners: (() => void)[] = [];
  return {
    matches,
    addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
    change(next: boolean) {
      this.matches = next;
      for (const listener of listeners) listener();
    },
  };
}

test('turning on reduced motion while the page is open pauses', () => {
  const query = motionQuery(false);
  let pauses = 0;
  pauseWhenReduced(query, () => pauses++);
  query.change(true);
  expect(pauses).toBe(1);
});

test('turning reduced motion off does not pause', () => {
  const query = motionQuery(true);
  let pauses = 0;
  pauseWhenReduced(query, () => pauses++);
  query.change(false);
  expect(pauses).toBe(0);
});

describe('playVideo', () => {
  const video = (result: Promise<void>) => ({ play: () => result });

  test('a refused autoplay calls onBlocked', async () => {
    const onBlocked = vi.fn();
    await playVideo(video(Promise.reject(new DOMException('', 'NotAllowedError'))), onBlocked);
    expect(onBlocked).toHaveBeenCalledOnce();
  });

  test('a play cut short by a new source or a pause is not blocked autoplay', async () => {
    const onBlocked = vi.fn();
    await playVideo(video(Promise.reject(new DOMException('', 'AbortError'))), onBlocked);
    expect(onBlocked).not.toHaveBeenCalled();
  });

  test('a play that starts calls nothing', async () => {
    const onBlocked = vi.fn();
    await playVideo(video(Promise.resolve()), onBlocked);
    expect(onBlocked).not.toHaveBeenCalled();
  });
});

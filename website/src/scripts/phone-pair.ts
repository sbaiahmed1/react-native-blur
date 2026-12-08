/** Where to seek a follower video so it matches the leader, or null when it is close enough. The loop wrap does not count as drift. */
export function resyncTarget(
  leader: number,
  follower: number,
  loop: number,
  tolerance = 0.05
): number | null {
  let drift = follower - leader;
  if (drift > loop / 2) drift -= loop;
  if (drift < -loop / 2) drift += loop;
  return Math.abs(drift) <= tolerance ? null : leader;
}

type MotionQuery = { readonly matches: boolean; addEventListener(type: 'change', listener: () => void): void };

/** Calls pause when the visitor turns on reduced motion while the page is open. */
export function pauseWhenReduced(query: MotionQuery, pause: () => void) {
  query.addEventListener('change', () => {
    if (query.matches) pause();
  });
}

/** Plays a video and calls onBlocked when the browser refuses autoplay. A play cut short by a new source, load() or pause() is not a refusal. */
export function playVideo(video: Pick<HTMLVideoElement, 'play'>, onBlocked: () => void): Promise<void> {
  return video.play().then(
    () => {},
    (error: unknown) => {
      if ((error as { name?: string } | null)?.name === 'NotAllowedError') onBlocked();
    }
  );
}

const SWAP_MS = 160;
const LOOPS_PER_FILM = 2;

/** Plays the iOS and Android clips in sync, switches films from the picker, and auto-advances until the visitor touches it. */
export function initPhonePair(root: HTMLElement) {
  const ios = root.querySelector<HTMLVideoElement>('[data-phone="ios"] video');
  const android = root.querySelector<HTMLVideoElement>('[data-phone="android"] video');
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const pause = root.querySelector<HTMLButtonElement>('[data-pause]');
  const note = root.querySelector<HTMLElement>('[data-android-note]');
  if (!ios || !android || tabs.length === 0) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let touched = false;
  let playing = !reduced.matches;
  let loops = 0;
  let last = 0;
  let swap = 0;

  const androidOn = () => tabs[current]?.dataset.android !== 'none';
  const videos = () => (androidOn() ? [ios, android] : [ios]);

  function setPlaying(next: boolean) {
    playing = next;
    pause?.setAttribute('aria-label', next ? 'Pause the videos' : 'Play the videos');
    pause?.setAttribute('data-state', next ? 'playing' : 'paused');
    for (const video of [ios!, android!]) {
      if (next && videos().includes(video)) void playVideo(video, () => setPlaying(false));
      else video.pause();
    }
  }

  function select(index: number, byVisitor: boolean) {
    if (byVisitor) touched = true;
    current = (index + tabs.length) % tabs.length;
    const tab = tabs[current]!;
    tabs.forEach((t, i) => {
      t.setAttribute('aria-selected', String(i === current));
      t.tabIndex = i === current ? 0 : -1;
    });
    root.dataset.film = tab.dataset.film;
    root.toggleAttribute('data-ios-only', !androidOn());
    if (note) note.textContent = tab.dataset.note ?? '';
    const docs = root.querySelector<HTMLAnchorElement>('[data-docs-link]');
    if (docs && tab.dataset.docs) {
      docs.href = tab.dataset.docs;
      const name = docs.querySelector('code');
      if (name) name.textContent = tab.dataset.component ?? '';
    }
    root.classList.add('is-switching');
    window.clearTimeout(swap);
    swap = window.setTimeout(() => {
      for (const [video, prefix] of [[ios!, 'ios'], [android!, 'android']] as const) {
        const src = tab.dataset[`${prefix}Src`];
        if (!src) continue;
        video.poster = tab.dataset[`${prefix}Poster`] ?? '';
        video.src = src;
        video.load();
      }
      for (const [label, prefix] of [['ios', 'ios'], ['android', 'android']] as const) {
        const sticker = root.querySelector<HTMLElement>(`[data-sticker="${label}"] [data-technique]`);
        if (sticker) sticker.textContent = tab.dataset[`${prefix}Technique`] ?? '';
      }
      loops = 0;
      last = 0;
      root.classList.remove('is-switching');
      if (playing && !document.hidden) setPlaying(true);
    }, SWAP_MS);
  }

  ios.addEventListener('timeupdate', () => {
    if (ios.currentTime < last) {
      loops += 1;
      if (!touched && loops >= LOOPS_PER_FILM) select(current + 1, false);
    }
    last = ios.currentTime;
    if (!androidOn() || android.paused) return;
    const target = resyncTarget(ios.currentTime, android.currentTime, ios.duration || 6);
    if (target !== null) android.currentTime = target;
  });

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i, true));
    tab.addEventListener('keydown', (event) => {
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      select(current + step, true);
      tabs[current]?.focus();
    });
  });

  pause?.addEventListener('click', () => {
    touched = true;
    setPlaying(!playing);
  });

  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-show-platform]')) {
    button.addEventListener('click', () => {
      root.dataset.platform = button.dataset.showPlatform;
      for (const b of root.querySelectorAll('[data-show-platform]')) {
        b.setAttribute('aria-pressed', String(b === button));
      }
    });
  }

  pauseWhenReduced(reduced, () => setPlaying(false));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      for (const video of videos()) video.pause();
    } else if (playing) {
      android.currentTime = ios.currentTime;
      setPlaying(true);
    }
  });

  setPlaying(playing);
}

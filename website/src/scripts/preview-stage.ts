import { pauseWhenReduced, playVideo, resyncTarget } from './phone-pair';

export type StageView = 'ios' | 'android' | 'web';
export type StageTab = StageView | 'native';
export type StageState = { view: StageView; webLoaded: boolean };

/** The stage after a tab is chosen. The web version loads on the first Web choice and stays loaded. */
export function chooseTab(state: StageState, tab: StageTab): { state: StageState; loadWeb: boolean } {
  const view: StageView = tab === 'native' ? (state.view === 'web' ? 'ios' : state.view) : tab;
  const loadWeb = view === 'web' && !state.webLoaded;
  return { state: { view, webLoaded: state.webLoaded || loadWeb }, loadWeb };
}

/** The tab a key moves to among the visible tabs, or null for any other key. */
export function stepTab(tabs: string[], current: string, key: string): string | null {
  const i = tabs.indexOf(current);
  if (key === 'ArrowRight') return tabs[(i + 1) % tabs.length] ?? null;
  if (key === 'ArrowLeft') return tabs[(i - 1 + tabs.length) % tabs.length] ?? null;
  if (key === 'Home') return tabs[0] ?? null;
  if (key === 'End') return tabs[tabs.length - 1] ?? null;
  return null;
}

/** The message that plays or pauses the film in the Web tab's frame: it runs only while the stage plays, shows Web and is on screen. */
export function filmMessage(state: StageState, playing: boolean, visible: boolean) {
  return { type: 'rnb-film', playing: playing && visible && state.view === 'web' } as const;
}

/** Whether a message is the film telling the stage it listens. */
export function isFilmReady(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'rnb-film-ready';
}

/** The pause button's name for what is on show. */
export function pauseLabel(view: StageView, playing: boolean): string {
  return `${playing ? 'Pause' : 'Play'} ${view === 'web' ? 'the web version' : 'the videos'}`;
}

/** Wires a docs preview stage: tabs, the lazy web version, synced playback while in view, and the pause button for the videos and the web version. */
export function initPreviewStage(root: HTMLElement) {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const ios = root.querySelector<HTMLVideoElement>('[data-phone="ios"] video');
  const android = root.querySelector<HTMLVideoElement>('[data-phone="android"] video');
  const frame = root.querySelector<HTMLIFrameElement>('iframe[data-src]');
  const pause = root.querySelector<HTMLButtonElement>('[data-pause]');
  if (!ios || !android || !frame) return;

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let state: StageState = { view: 'ios', webLoaded: false };
  let playing = !motion.matches;
  let visible = false;

  const visibleTabs = () => tabs.filter((tab) => tab.offsetParent !== null);

  function render() {
    root.dataset.view = state.view;
    for (const tab of tabs) {
      const name = tab.dataset.tab as StageTab;
      const selected = name === 'native' ? state.view !== 'web' : name === state.view;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    sync();
  }

  function sync() {
    const run = playing && visible && state.view !== 'web';
    for (const video of [ios!, android!]) {
      if (run)
        void playVideo(video, () => {
          playing = false;
          sync();
        });
      else video.pause();
    }
    if (state.webLoaded) frame!.contentWindow?.postMessage(filmMessage(state, playing, visible), location.origin);
    pause?.setAttribute('aria-label', pauseLabel(state.view, playing));
    pause?.setAttribute('data-state', playing ? 'playing' : 'paused');
  }

  function choose(tab: StageTab) {
    const next = chooseTab(state, tab);
    state = next.state;
    if (next.loadWeb) frame!.src = frame!.dataset.src!;
    render();
  }

  for (const tab of tabs) {
    tab.addEventListener('click', () => choose(tab.dataset.tab as StageTab));
    tab.addEventListener('keydown', (event) => {
      const target = stepTab(visibleTabs().map((t) => t.dataset.tab!), tab.dataset.tab!, event.key);
      if (!target) return;
      event.preventDefault();
      choose(target as StageTab);
      visibleTabs().find((t) => t.dataset.tab === target)?.focus();
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source === frame.contentWindow && isFilmReady(event.data)) sync();
  });

  pause?.addEventListener('click', () => {
    playing = !playing;
    sync();
  });

  ios.addEventListener('timeupdate', () => {
    const target = resyncTarget(ios.currentTime, android.currentTime, ios.duration || 6);
    if (target !== null && !android.paused) android.currentTime = target;
  });

  pauseWhenReduced(motion, () => {
    playing = false;
    sync();
  });

  new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    sync();
  }).observe(root);

  render();
}

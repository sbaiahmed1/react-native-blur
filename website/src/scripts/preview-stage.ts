import { resyncTarget } from './phone-pair';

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

/** Wires a docs preview stage: tabs, the lazy web version, synced playback while in view, and the pause button. */
export function initPreviewStage(root: HTMLElement) {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const ios = root.querySelector<HTMLVideoElement>('[data-phone="ios"] video');
  const android = root.querySelector<HTMLVideoElement>('[data-phone="android"] video');
  const frame = root.querySelector<HTMLIFrameElement>('iframe[data-src]');
  const pause = root.querySelector<HTMLButtonElement>('[data-pause]');
  if (!ios || !android || !frame) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let state: StageState = { view: 'ios', webLoaded: false };
  let playing = !reduced;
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
      if (run) video.play().catch(() => {});
      else video.pause();
    }
    pause?.setAttribute('aria-label', playing ? 'Pause the videos' : 'Play the videos');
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

  pause?.addEventListener('click', () => {
    playing = !playing;
    sync();
  });

  ios.addEventListener('timeupdate', () => {
    const target = resyncTarget(ios.currentTime, android.currentTime, ios.duration || 6);
    if (target !== null && !android.paused) android.currentTime = target;
  });

  new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false;
    sync();
  }).observe(root);

  render();
}

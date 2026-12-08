import { useEffect } from 'react';
import type { SharedValue } from 'react-native-reanimated';

import { playingFromMessage } from './film-messages';

type StageMessage = { origin: string; data: unknown };
type Listener = (event: StageMessage) => void;
type Page = {
  location: { origin: string };
  parent: { postMessage(message: unknown, origin: string): void };
  addEventListener: (type: 'message', listener: Listener) => void;
  removeEventListener: (type: 'message', listener: Listener) => void;
};

/** Plays and pauses the film when the docs stage around its frame says so, after telling the stage it listens. Messages from other sites are ignored. */
export function useStagePlayback(running: SharedValue<boolean>) {
  useEffect(() => {
    const page = globalThis as unknown as Partial<Page>;
    if (!page.addEventListener || !page.removeEventListener || !page.location)
      return;
    const origin = page.location.origin;
    const onMessage: Listener = (event) => {
      if (event.origin !== origin) return;
      const playing = playingFromMessage(event.data);
      if (playing !== null) running.set(playing);
    };
    page.addEventListener('message', onMessage);
    if (page.parent && page.parent !== (page as unknown))
      page.parent.postMessage({ type: 'rnb-film-ready' }, origin);
    return () => page.removeEventListener?.('message', onMessage);
  }, [running]);
}

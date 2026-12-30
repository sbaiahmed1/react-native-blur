import { useSyncExternalStore } from 'react';
import { useWindowDimensions } from 'react-native';

const subscribe = () => () => {};
const live = () => true;
const prerendered = () => false;

/** The window's width, or 0 in a pre-rendered page and its first render in the browser, which must match. */
export function useWindowWidth(): number {
  const { width } = useWindowDimensions();
  return useSyncExternalStore(subscribe, live, prerendered) ? width : 0;
}

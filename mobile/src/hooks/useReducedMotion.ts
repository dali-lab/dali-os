import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

let reduced = false;
const listeners = new Set<() => void>();

function update(next: boolean) {
  if (next === reduced) return;
  reduced = next;
  listeners.forEach((l) => l());
}

AccessibilityInfo.isReduceMotionEnabled().then(update).catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', update);

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the phone asks apps to cut down on movement. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => reduced);
}

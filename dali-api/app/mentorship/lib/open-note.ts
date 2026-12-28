import { useSyncExternalStore } from "react";

// How many note cards are open right now. While one is, no week cell shows its
// hover preview: the card that grew out of the preview is the only thing on screen.
let open = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Call once per open note card; the returned function closes it. */
export function markNoteOpen(): () => void {
  open += 1;
  emit();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    open -= 1;
    emit();
  };
}

export function useAnyNoteOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => open > 0,
    () => false,
  );
}

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { SaveBar } from "~/components/ui/SaveBar";

type PartState = { label: string; dirty: boolean; saving: boolean; invalid: string | null; error: string | null };
type Part = PartState & { save: () => void; discard: () => void };
type Actions = Pick<Part, "save" | "discard">;

const SetupSaveContext = createContext<(key: string, part: Part | null) => void>(() => {});

/** What the last save answered. A redirect leaves the fetcher holding the reply before it, which is dropped here. */
export function useSaveReply<T>(fetcher: { state: string; data: T | undefined }): T | null {
  const busy = fetcher.state !== "idle";
  const [wasBusy, setWasBusy] = useState(busy);
  const [before, setBefore] = useState<T | undefined>(undefined);
  if (busy !== wasBusy) {
    setWasBusy(busy);
    if (busy) setBefore(fetcher.data);
  }
  return busy || fetcher.data === before ? null : (fetcher.data ?? null);
}

/** Puts one card's edits behind the Setup tab's save bar. */
export function useSetupPart(key: string, part: Part) {
  const report = useContext(SetupSaveContext);
  useLayoutEffect(() => report(key, part));
  useEffect(() => () => report(key, null), [report, key]);
}

/** One save bar for every card on the Setup tab. Cards save one after another, and the first refusal stops the rest. */
export function SetupSaveBar({ children }: { children: ReactNode }) {
  const [parts, setParts] = useState<Record<string, PartState>>({});
  const actions = useRef(new Map<string, Actions>());
  const [queue, setQueue] = useState<string[]>([]);
  const running = useRef<{ key: string; seenSaving: boolean } | null>(null);

  const report = useCallback((key: string, part: Part | null) => {
    if (!part) {
      actions.current.delete(key);
      setParts(({ [key]: _gone, ...rest }) => rest);
      return;
    }
    const { save, discard, ...state } = part;
    actions.current.set(key, { save, discard });
    setParts((prev) => (JSON.stringify(prev[key]) === JSON.stringify(state) ? prev : { ...prev, [key]: state }));
  }, []);

  useEffect(() => {
    const key = queue[0];
    if (!key) return;
    const part = parts[key];
    if (running.current?.key !== key) {
      running.current = { key, seenSaving: false };
      actions.current.get(key)?.save();
    } else if (part?.saving) {
      running.current.seenSaving = true;
    } else if (!part?.dirty || running.current.seenSaving) {
      running.current = null;
      setQueue(part?.error ? [] : (q) => q.slice(1));
    }
  }, [queue, parts]);

  const dirty = Object.entries(parts).filter(([, p]) => p.dirty);
  const problem = dirty.map(([, p]) => p).find((p) => p.invalid ?? p.error);

  return (
    <SetupSaveContext.Provider value={report}>
      {children}
      <SaveBar
        dirty={dirty.length > 0}
        saving={queue.length > 0 || dirty.some(([, p]) => p.saving)}
        disabled={dirty.some(([, p]) => p.invalid !== null)}
        error={problem ? `${problem.label}: ${problem.invalid ?? problem.error}` : null}
        changed={dirty.map(([, p]) => p.label)}
        onDiscard={() => dirty.forEach(([key]) => actions.current.get(key)?.discard())}
        onSave={() => setQueue(dirty.map(([key]) => key))}
      />
    </SetupSaveContext.Provider>
  );
}

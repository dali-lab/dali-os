import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { TaskStatus } from "~/projects/lib/task-board";

export type NewTaskSeed = {
  kind?: "epic" | "story" | "task";
  status?: TaskStatus;
  sprintStartsOn?: number | null;
  storyId?: string | null;
  epicId?: string | null;
  ownerId?: string | null;
  offeringId?: string | null;
};

type NewTaskState = { open: boolean; seed: NewTaskSeed; nonce: number };

type NewTaskContextValue = {
  state: NewTaskState;
  open: (seed?: NewTaskSeed) => void;
  close: () => void;
};

const NewTaskContext = createContext<NewTaskContextValue | null>(null);

export function NewTaskProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<NewTaskState>({ open: false, seed: {}, nonce: 0 });
  const open = useCallback((seed: NewTaskSeed = {}) => setState((s) => ({ open: true, seed, nonce: s.nonce + 1 })), []);
  const close = useCallback(() => setState((s) => ({ ...s, open: false })), []);
  const value = useMemo(() => ({ state, open, close }), [state, open, close]);
  return <NewTaskContext.Provider value={value}>{children}</NewTaskContext.Provider>;
}

export function useNewTask(): NewTaskContextValue {
  const ctx = useContext(NewTaskContext);
  if (!ctx) throw new Error("useNewTask must be used inside NewTaskProvider");
  return ctx;
}

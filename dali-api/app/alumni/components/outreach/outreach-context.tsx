import { createContext, useContext, useMemo, type ReactNode } from "react";
import { alumLookup, type OutreachBoardExtras } from "~/alumni/lib/outreach-model";
import type { RosterRow } from "~/alumni/lib/roster-rows";

export type OutreachContextValue = OutreachBoardExtras & {
  rows: RosterRow[];
  alumni: Map<string, RosterRow>;
  currentUserId: string;
  owners: { id: string; name: string; photoUrl?: string | null }[];
};

const OutreachContext = createContext<OutreachContextValue | null>(null);

export function OutreachProvider({
  rows,
  extras,
  currentUserId,
  owners,
  children,
}: {
  rows: RosterRow[];
  extras: OutreachBoardExtras;
  currentUserId: string;
  owners: { id: string; name: string; photoUrl?: string | null }[];
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ ...extras, rows, alumni: alumLookup(rows), currentUserId, owners }),
    [extras, rows, currentUserId, owners],
  );
  return <OutreachContext.Provider value={value}>{children}</OutreachContext.Provider>;
}

export function useOutreach(): OutreachContextValue {
  const ctx = useContext(OutreachContext);
  if (!ctx) throw new Error("useOutreach must be used inside OutreachProvider");
  return ctx;
}

export function useOutreachOptional(): OutreachContextValue | null {
  return useContext(OutreachContext);
}

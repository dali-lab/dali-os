import { useCallback, useEffect, useRef, useState } from "react";

export type InterviewMode = "in-person" | "online";
export type ApiSlot = { startTime: string; endTime: string };

type SlotsState = { status: "loading" | "error" | "ready"; slots: ApiSlot[]; mode: InterviewMode | null };

function readMode(res: Response): InterviewMode | null {
  const mode = res.headers.get("X-Interview-Mode");
  return mode === "in-person" || mode === "online" ? mode : null;
}

export function useInterviewSlots(cycleId: string, domainId: string | null | undefined, enabled = true) {
  const [state, setState] = useState<SlotsState>({ status: "loading", slots: [], mode: null });
  const requestId = useRef(0);

  const reload = useCallback(async () => {
    if (!domainId) return;
    const id = ++requestId.current;
    setState((s) => ({ ...s, status: "loading" }));
    try {
      const res = await fetch(
        `/api/hiring/cycles/${cycleId}/available-slots?domainId=${encodeURIComponent(domainId)}`,
        { credentials: "include" },
      );
      if (!res.ok) throw new Error(`available-slots ${res.status}`);
      const slots = (await res.json()) as ApiSlot[];
      if (id === requestId.current) setState({ status: "ready", slots, mode: readMode(res) });
    } catch {
      if (id === requestId.current) setState((s) => ({ ...s, status: "error" }));
    }
  }, [cycleId, domainId]);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  return { ...state, reload };
}

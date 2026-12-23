import { useCallback, useEffect, useRef, useState } from "react";
import type { AttendancePromptPayload } from "~/calendar/lib/attendance-prompt";
import type { AttendancePanelData } from "./types";

const ARM_WINDOW_MS = 12 * 60 * 60_000;
const REFETCH_DEBOUNCE_MS = 250;

export const promptDismissKey = (meetingId: string, occurrenceStart: string) =>
  `attendance-prompt:${meetingId}:${occurrenceStart}`;

function wasDismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function rememberDismissed(key: string): void {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // Private mode: the modal can come back on reload, which is harmless.
  }
}

export type AttendancePromptState = {
  open: boolean;
  data: AttendancePromptPayload | null;
  setPanel: (update: (panel: AttendancePanelData) => AttendancePanelData) => void;
  refresh: () => Promise<void>;
  close: () => void;
};

export function useAttendancePrompt({
  meetingId,
  occurrenceStart,
  enabled,
  now = () => Date.now(),
}: {
  meetingId: string;
  occurrenceStart: string;
  enabled: boolean;
  now?: () => number;
}): AttendancePromptState {
  const [data, setData] = useState<AttendancePromptPayload | null>(null);
  const [open, setOpen] = useState(false);
  const dismissKey = promptDismissKey(meetingId, occurrenceStart);
  const nowRef = useRef(now);
  nowRef.current = now;

  const fetchPayload = useCallback(async (): Promise<AttendancePromptPayload | null> => {
    try {
      const res = await fetch(
        `/api/scheduled-meetings/${meetingId}/attendance-prompt?occurrence=${encodeURIComponent(occurrenceStart)}`,
        { credentials: "include" },
      );
      if (!res.ok) return null;
      return (await res.json()) as AttendancePromptPayload;
    } catch {
      return null;
    }
  }, [meetingId, occurrenceStart]);

  const refresh = useCallback(async () => {
    const next = await fetchPayload();
    if (next) setData(next);
  }, [fetchPayload]);

  useEffect(() => {
    if (!enabled || wasDismissed(dismissKey)) return;
    const startMs = new Date(occurrenceStart).getTime();
    if (Math.abs(nowRef.current() - startMs) > ARM_WINDOW_MS) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const claim = async () => {
      if (cancelled || wasDismissed(dismissKey)) return;
      try {
        const res = await fetch(`/api/scheduled-meetings/${meetingId}/attendance-prompt`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ occurrence: occurrenceStart }),
        });
        const body = (await res.json().catch(() => null)) as { claimed?: boolean; reason?: string; askAt?: string } | null;
        if (cancelled) return;
        if (body?.claimed) {
          const fresh = await fetchPayload();
          if (cancelled || !fresh) return;
          setData(fresh);
          setOpen(true);
        } else if (body?.reason === "too_early" && body.askAt) {
          timer = setTimeout(() => void claim(), Math.max(1_000, new Date(body.askAt).getTime() - nowRef.current()));
        }
      } catch {
        // A failed claim just means no modal this time; the end-of-meeting reminder still comes.
      }
    };

    void (async () => {
      const payload = await fetchPayload();
      if (cancelled || !payload) return;
      setData(payload);
      if (payload.claim === "mine") {
        setOpen(true);
        return;
      }
      if (payload.claim === "taken") return;
      const skew = new Date(payload.serverNow).getTime() - nowRef.current();
      const endMs = new Date(payload.panel.endIso).getTime() - skew;
      if (nowRef.current() >= endMs) return;
      const wait = new Date(payload.askAt).getTime() - skew - nowRef.current();
      timer = setTimeout(() => void claim(), Math.max(0, wait));
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, meetingId, occurrenceStart, dismissKey, fetchPayload]);

  useEffect(() => {
    if (!open || typeof EventSource === "undefined") return;
    const source = new EventSource(`/api/scheduled-meetings/${meetingId}/attendance-stream`);
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const onEvent = () => {
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => void refresh(), REFETCH_DEBOUNCE_MS);
    };
    source.addEventListener("change", onEvent);
    source.addEventListener("sync", onEvent);
    return () => {
      if (debounce) clearTimeout(debounce);
      source.close();
    };
  }, [open, meetingId, refresh]);

  const setPanel = useCallback((update: (panel: AttendancePanelData) => AttendancePanelData) => {
    setData((prev) => (prev ? { ...prev, panel: update(prev.panel) } : prev));
  }, []);

  const close = useCallback(() => {
    rememberDismissed(dismissKey);
    setOpen(false);
  }, [dismissKey]);

  return { open, data, setPanel, refresh, close };
}

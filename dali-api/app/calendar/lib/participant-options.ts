import { useEffect, useState } from "react";
import type { ParticipantOptions } from "~/calendar/lib/types";

export const EMPTY_PARTICIPANTS: ParticipantOptions = { groups: [], users: [], mentorPairs: [] };

// Reused for this long, so moving between weeks or reopening the create form
// doesn't re-read the whole directory, while a group created in another tab
// still shows up within a few minutes.
export const PARTICIPANTS_MAX_AGE_MS = 5 * 60_000;

let cached: { at: number; promise: Promise<ParticipantOptions> } | null = null;

export function fetchParticipantOptions(): Promise<ParticipantOptions> {
  if (cached && Date.now() - cached.at < PARTICIPANTS_MAX_AGE_MS) return cached.promise;
  const promise = fetch("/api/calendar/participants", { credentials: "include" }).then((res) => {
    if (!res.ok) throw new Error(`participants: ${res.status}`);
    return res.json() as Promise<ParticipantOptions>;
  });
  const entry = { at: Date.now(), promise };
  cached = entry;
  promise.catch(() => {
    if (cached === entry) cached = null;
  });
  return promise;
}

export function resetParticipantOptionsForTests(): void {
  cached = null;
}

export type DirectoryStatus = "loading" | "ready" | "failed";

/** What a people search says before it has anyone to match. */
export const DIRECTORY_STATUS_LINE: Record<Exclude<DirectoryStatus, "ready">, string> = {
  loading: "Loading people and groups…",
  failed: "Couldn't load people and groups. Reload the page to try again.",
};

/**
 * The lab directory, fetched after mount and again (if stale) whenever
 * `refreshKey` changes. Empty until it arrives, or when `enabled` is false.
 */
export function useParticipantOptions(
  enabled: boolean,
  refreshKey?: unknown,
): { options: ParticipantOptions; status: DirectoryStatus } {
  const [options, setOptions] = useState<ParticipantOptions>(EMPTY_PARTICIPANTS);
  const [status, setStatus] = useState<DirectoryStatus>("loading");
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    setStatus((s) => (s === "ready" ? s : "loading"));
    fetchParticipantOptions().then(
      (next) => {
        if (!live) return;
        setOptions(next);
        setStatus("ready");
      },
      () => live && setStatus((s) => (s === "ready" ? s : "failed")),
    );
    return () => {
      live = false;
    };
  }, [enabled, refreshKey]);
  return { options, status: enabled ? status : "ready" };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { useFetcher, useFormAction } from "react-router";
import { sameContent } from "~/journeys/lib/journey";
import { mergeJourney, resolveConflicts, type MergeConflict } from "~/journeys/lib/journey-merge";
import type { Journey, JourneyContent } from "~/journeys/lib/types";

export type SaveState = "saved" | "unsaved" | "saving" | "conflict" | "error";

export interface PendingConflict {
  theirs: JourneyContent;
  merged: JourneyContent;
  conflicts: MergeConflict[];
  version: string;
}

type SaveResponse =
  | { ok: true; intent: string; version?: string; merged?: JourneyContent; offered?: number }
  | { ok: false; status: number; error: string; conflict?: PendingConflict };

const SAVE_DELAY_MS = 800;

function contentOf({ id: _id, ...rest }: Journey): JourneyContent {
  return rest;
}

/**
 * The editor's working copy of a draft. Edits apply locally at once and are
 * saved after a short pause; each save carries the version it was based on so
 * the server can refuse it if someone else saved in between.
 */
export function useDraftAutosave(initial: Journey, initialVersion: string) {
  const [draft, setDraft] = useState(initial);
  const [state, setState] = useState<SaveState>("saved");
  const [error, setError] = useState<string | null>(null);
  const fetcher = useFetcher<SaveResponse>();
  const action = useFormAction();
  const version = useRef(initialVersion);
  const latest = useRef(draft);
  latest.current = draft;
  // The draft as of the last save sent, to tell whether edits landed during it.
  const sentRef = useRef<Journey | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [inFlight, setInFlight] = useState<"save" | "publish" | null>(null);
  const [publishedTo, setPublishedTo] = useState<{ offered: number } | null>(null);
  // The draft as the server last had it: what a stale save is merged against.
  const baseRef = useRef<JourneyContent>(contentOf(initial));
  const [pending, setPending] = useState<PendingConflict | null>(null);
  const [mergedCount, setMergedCount] = useState(0);

  const handled = useRef<SaveResponse | undefined>(undefined);
  const publishNext = useRef(false);
  const [publishQueued, setPublishQueued] = useState(false);
  const busy = fetcher.state !== "idle";

  const send = useCallback(
    (intent: "save" | "publish") => {
      window.clearTimeout(timer.current);
      // The server may already have the save in flight, so this one merges from that.
      const base = busy && sentRef.current ? contentOf(sentRef.current) : baseRef.current;
      sentRef.current = latest.current;
      setInFlight(intent);
      setState("saving");
      fetcher.submit(
        { intent, draft: contentOf(latest.current), version: version.current, ...(intent === "save" ? { base } : {}) } as never,
        { method: "post", action, encType: "application/json" },
      );
    },
    [fetcher, action, busy],
  );

  const sendRef = useRef(send);
  sendRef.current = send;

  const edit = useCallback((fn: (j: Journey) => Journey) => {
    setDraft((d) => fn(d));
    setState((s) => (s === "conflict" ? s : "unsaved"));
  }, []);

  useEffect(() => {
    if (state !== "unsaved" || fetcher.state !== "idle") return;
    timer.current = window.setTimeout(() => send("save"), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer.current);
  }, [state, draft, fetcher.state, send]);

  useEffect(() => {
    const res = fetcher.data;
    if (fetcher.state !== "idle" || !res || handled.current === res) return;
    handled.current = res;
    setInFlight(null);
    const publishAfter = publishNext.current;
    publishNext.current = false;
    setPublishQueued(false);
    if (res.ok) {
      if (res.version) version.current = res.version;
      if (res.intent === "publish") setPublishedTo({ offered: res.offered ?? 0 });
      setError(null);
      if (res.merged) {
        const edited = sentRef.current !== null && sentRef.current !== latest.current;
        // Anything typed while the save was in flight is merged over the result.
        const next = edited ? mergeJourney(contentOf(sentRef.current!), contentOf(latest.current), res.merged).merged : res.merged;
        baseRef.current = res.merged;
        setDraft({ ...next, id: latest.current.id } as Journey);
        if (!sentRef.current || !sameContent(res.merged, contentOf(sentRef.current))) setMergedCount((n) => n + 1);
        setState(edited ? "unsaved" : "saved");
      } else {
        if (sentRef.current) baseRef.current = contentOf(sentRef.current);
        setState(sentRef.current === latest.current ? "saved" : "unsaved");
        if (publishAfter) sendRef.current("publish");
      }
    } else if (res.status === 409 && res.conflict) {
      setError(res.error);
      setPending(res.conflict);
      setState("conflict");
    } else {
      setError(res.error);
      setState(res.status === 409 ? "conflict" : "error");
    }
  }, [fetcher.state, fetcher.data]);

  /** Settles an overlap: the listed conflicts keep the viewer's side, the rest take the other person's. Then saves. */
  const resolve = useCallback((keepMine: ReadonlySet<string>) => {
    if (!pending) return;
    const resolved = resolveConflicts(pending.merged, pending.conflicts, keepMine);
    version.current = pending.version;
    baseRef.current = pending.theirs;
    setPending(null);
    setError(null);
    setDraft({ ...resolved, id: latest.current.id } as Journey);
    setState("unsaved");
  }, [pending]);

  // React Router drops the answer to a hidden kept tab's save, so it is sent again when the tab is shown.
  const leave = useRef({ state, send });
  leave.current = { state, send };
  const owed = useRef(false);
  useEffect(() => {
    if (owed.current) {
      owed.current = false;
      leave.current.send("save");
    }
    return () => {
      const now = leave.current;
      owed.current = now.state === "unsaved" || now.state === "saving";
      if (now.state === "unsaved") now.send("save");
    };
  }, []);

  useEffect(() => {
    if (state === "saved") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  return {
    draft,
    edit,
    state,
    error,
    /** Saves any pending edits and publishes them, in one request. */
    publish: () => {
      if (!busy) return send("publish");
      publishNext.current = true;
      setPublishQueued(true);
    },
    retry: () => send("save"),
    publishing: publishQueued || inFlight === "publish",
    /** The last successful publish: how many people were offered it. */
    publishedTo,
    /** Overlapping changes waiting for the editor to choose a side. */
    pending,
    resolve,
    /** Bumps each time a stale save merged cleanly with someone else's changes. */
    mergedCount,
  };
}

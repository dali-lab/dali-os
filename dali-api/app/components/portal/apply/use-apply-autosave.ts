import { useCallback, useEffect, useRef, useState } from "react";

export type AutosaveStatus = "idle" | "saving" | "saved" | "error";

export const SAVE_CLOSED_MESSAGE = "This application can't be changed anymore. Reload the page to see why.";
export const SAVE_SIGNED_OUT_MESSAGE = "You're signed out. Sign in again to keep saving.";
export const SAVE_FAILED_MESSAGE = "Couldn't save your changes. Check your connection and try again.";

export function saveFailureMessage(res: Pick<Response, "ok" | "status" | "redirected">): string | null {
  if (res.redirected) return SAVE_SIGNED_OUT_MESSAGE;
  if (res.ok) return null;
  if (res.status === 409) return SAVE_CLOSED_MESSAGE;
  if (res.status === 401 || res.status === 403) return SAVE_SIGNED_OUT_MESSAGE;
  return SAVE_FAILED_MESSAGE;
}

export function useApplyAutosave({
  url,
  buildBody,
  delayMs = 1500,
  initiallySaved = false,
}: {
  url: string;
  buildBody: () => URLSearchParams | null;
  delayMs?: number;
  initiallySaved?: boolean;
}) {
  const [status, setStatus] = useState<AutosaveStatus>(initiallySaved ? "saved" : "idle");
  const [error, setError] = useState<string | null>(null);
  const buildRef = useRef(buildBody);
  buildRef.current = buildBody;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const mounted = useRef(true);

  const send = useCallback(
    (body: URLSearchParams): Promise<void> => {
      const run = async () => {
        if (mounted.current) setStatus("saving");
        let failure: string | null;
        try {
          const res = await fetch(url, { method: "POST", credentials: "include", body });
          failure = saveFailureMessage(res);
        } catch {
          failure = SAVE_FAILED_MESSAGE;
        }
        if (!mounted.current) return;
        setError(failure);
        setStatus(failure ? "error" : "saved");
      };
      chain.current = chain.current.then(run, run);
      return chain.current;
    },
    [url],
  );

  const saveNow = useCallback(
    (override?: (body: URLSearchParams) => void): Promise<void> => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      const body = buildRef.current();
      if (!body) return chain.current;
      override?.(body);
      return send(body);
    },
    [send],
  );

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void saveNow();
    }, delayMs);
  }, [delayMs, saveNow]);

  const flushPending = useCallback(() => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
    const body = buildRef.current();
    if (body) void fetch(url, { method: "POST", credentials: "include", body, keepalive: true }).catch(() => {});
  }, [url]);

  useEffect(() => {
    mounted.current = true;
    const onHide = () => {
      if (document.visibilityState === "hidden") flushPending();
    };
    window.addEventListener("beforeunload", flushPending);
    window.addEventListener("pagehide", flushPending);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("beforeunload", flushPending);
      window.removeEventListener("pagehide", flushPending);
      document.removeEventListener("visibilitychange", onHide);
      flushPending();
      mounted.current = false;
    };
  }, [flushPending]);

  return { status, error, schedule, saveNow, flushPending };
}

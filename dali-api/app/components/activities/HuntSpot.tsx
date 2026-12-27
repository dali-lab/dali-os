import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFetcher, useFetchers, useNavigation } from "react-router";
import { Check, Copy, Sparkles } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { huntSpotKind, readHuntOverlay, type HuntSpotKey } from "~/activities/hunt-spots";
import { openActivity, useActiveActivities } from "./ActivitiesProvider";

const RECHECK_MS = 30_000;

/** The live hunt (if any) that keeps a code at this spot. */
export function useHuntForSpot(spot: HuntSpotKey): string | null {
  const activities = useActiveActivities();
  const hunt = activities.find(
    (a) => a.kind === "scavenger_hunt" && readHuntOverlay(a.overlay)?.spots.includes(spot),
  );
  return hunt?.id ?? null;
}

function useMutationsSettled(onSettled: () => void) {
  const navigation = useNavigation();
  const fetchers = useFetchers();
  const busy =
    (navigation.state !== "idle" && !!navigation.formMethod && navigation.formMethod !== "GET") ||
    fetchers.some((f) => f.state !== "idle" && !!f.formMethod && f.formMethod !== "GET");
  const wasBusy = useRef(false);
  const cb = useRef(onSettled);
  cb.current = onSettled;
  useEffect(() => {
    if (wasBusy.current && !busy) cb.current();
    wasBusy.current = busy;
  }, [busy]);
}

type SpotLoaderProps = {
  huntId: string;
  spot: HuntSpotKey;
  /** Changes when the page knows the task may be done (for saves made without a form). */
  recheck?: unknown;
  /** A window event the page fires when the task may be done. */
  recheckEvent?: string;
};

// Task spots re-check after any form or fetcher submission, on focus, on the
// page's own signal, and on a slow timer: some features save with plain fetch.
function useSpotCodeFor({ huntId, spot, recheck, recheckEvent }: SpotLoaderProps): string | null {
  const fetcher = useFetcher<{ code: string | null }>();
  const { load } = fetcher;
  const code = fetcher.data?.code ?? null;
  const url = `/api/activities/${huntId}/spots/${spot}`;
  const isTask = huntSpotKind(spot) === "task";

  useEffect(() => {
    load(url);
  }, [url, load, recheck]);

  useMutationsSettled(() => {
    if (isTask && !code) load(url);
  });

  useEffect(() => {
    if (!isTask || code) return;
    const again = () => {
      if (document.visibilityState === "visible") load(url);
    };
    const timer = window.setInterval(again, RECHECK_MS);
    window.addEventListener("focus", again);
    if (recheckEvent) window.addEventListener(recheckEvent, again);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", again);
      if (recheckEvent) window.removeEventListener(recheckEvent, again);
    };
  }, [url, isTask, code, load, recheckEvent]);

  return code;
}

function SpotLoader(props: SpotLoaderProps & { children: (code: string) => ReactNode }) {
  const code = useSpotCodeFor(props);
  return code ? <>{props.children(code)}</> : null;
}

/**
 * Hands a spot's code to code that can't render a popover (the pixel lab).
 * Mounts no router hooks unless a live hunt uses the spot.
 */
export function SpotCodeWatcher({
  spot,
  recheck,
  onCode,
}: {
  spot: HuntSpotKey;
  recheck?: unknown;
  onCode: (code: string | null) => void;
}) {
  const huntId = useHuntForSpot(spot);
  return huntId ? <Watch huntId={huntId} spot={spot} recheck={recheck} onCode={onCode} /> : null;
}

function Watch(props: SpotLoaderProps & { onCode: (code: string | null) => void }) {
  const code = useSpotCodeFor(props);
  const onCode = useRef(props.onCode);
  onCode.current = props.onCode;
  useEffect(() => {
    onCode.current(code);
  }, [code]);
  return null;
}

/**
 * A scavenger-hunt code on a page. Renders nothing unless a live hunt keeps a
 * code here that this member may see. Hidden spots sit quietly as a faint
 * spark; task spots appear once the member has done the task.
 */
export function HuntSpot({
  spot,
  className,
  recheck,
  recheckEvent,
  tone = "default",
}: Omit<SpotLoaderProps, "huntId"> & {
  className?: string;
  /** "onBand" for a spot sitting on a colored header band. */
  tone?: "default" | "onBand";
}) {
  const huntId = useHuntForSpot(spot);
  if (!huntId) return null;
  const earned = huntSpotKind(spot) === "task";

  return (
    <SpotLoader huntId={huntId} spot={spot} recheck={recheck} recheckEvent={recheckEvent}>
      {(code) => (
        <Popover
          ariaLabel="Scavenger hunt code"
          trigger={
            <button
              type="button"
              aria-label={earned ? "You unlocked a hunt code" : "Something is hidden here"}
              data-hunt-spot={spot}
              className={cn(
                "inline-flex shrink-0 items-center justify-center rounded-full transition",
                earned
                  ? "h-7 gap-1.5 bg-os-accent-ink/10 px-2.5 text-xs font-medium text-os-accent-ink hover:bg-os-accent-ink/20"
                  : cn(
                      "h-5 w-5 motion-safe:hover:scale-110",
                      tone === "onBand"
                        ? "text-os-on-band/40 hover:text-os-on-band"
                        : "text-muted-foreground/30 hover:text-os-accent-ink",
                    ),
                className,
              )}
            >
              <Sparkles className={earned ? "size-icon-sm" : "size-icon-sm"} aria-hidden />
              {earned && "Code unlocked"}
            </button>
          }
        >
          {(close) => <CodeCard code={code} huntId={huntId} earned={earned} onEnter={close} />}
        </Popover>
      )}
    </SpotLoader>
  );
}

function CodeCard({
  code,
  huntId,
  earned,
  onEnter,
}: {
  code: string;
  huntId: string;
  earned: boolean;
  onEnter?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex w-64 flex-col gap-3 p-1">
      <p className="text-xs text-muted-foreground">
        {earned ? "Nice work. That unlocked a hunt code." : "You found a hunt code."}
      </p>
      <p className="select-all rounded-os-item bg-muted px-3 py-2 text-center font-mono text-base font-semibold tracking-wider text-foreground">
        {code}
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={copy} className={buttonClasses("secondary")}>
          {copied ? <Check className="size-icon-sm" /> : <Copy className="size-icon-sm" />}
          {copied ? "Copied" : "Copy"}
        </button>
        <button
          type="button"
          onClick={() => {
            onEnter?.();
            openActivity({ id: huntId, prefill: code });
          }}
          className={cn(buttonClasses("primary"), "flex-1")}
        >
          Enter code
        </button>
      </div>
    </div>
  );
}

/** A task spot shown as an open card, for places a popover can't sit (inside a modal). */
export function HuntSpotCard({
  spot,
  recheck,
  onEnter,
  className,
}: Omit<SpotLoaderProps, "huntId" | "recheckEvent"> & {
  onEnter?: () => void;
  className?: string;
}) {
  const huntId = useHuntForSpot(spot);
  if (!huntId) return null;
  return (
    <SpotLoader huntId={huntId} spot={spot} recheck={recheck}>
      {(code) => (
        <div className={cn("rounded-os-item bg-os-accent-ink/10 p-3", className)}>
          <CodeCard code={code} huntId={huntId} earned={huntSpotKind(spot) === "task"} onEnter={onEnter} />
        </div>
      )}
    </SpotLoader>
  );
}

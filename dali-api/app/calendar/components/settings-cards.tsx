import { useFetcher } from "react-router";
import { useEffect, useState } from "react";
import { Plus, X, RotateCcw, Building2, Wifi } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Toggle } from "~/components/ui/Toggle";
import { Tooltip } from "~/components/ui/floating";
import {
  defaultWorkingHours,
  DEFAULT_WORK_START_MIN,
  DEFAULT_WORK_END_MIN,
} from "~/calendar/lib/calendar-defaults";
import { pendingForm } from "~/calendar/lib/fetcher-pending";
import { DAY_LABELS } from "~/calendar/lib/event-block";
import type { CalendarLinkDTO, WhDay } from "~/calendar/lib/types";
import { TimeField } from "~/components/ui/TimeField";
import { Button } from "~/components/ui/Button";

/* ------------------------------------------------------------------ */
/* SectionHeader                                                       */
/* ------------------------------------------------------------------ */

/** A section header on the calendar's settings surfaces: glyph, title, at most
 *  one line of context, and an optional trailing action. Anything longer than a
 *  line belongs in the control itself, not above it. Shared by the Availability
 *  and Calendars panels so the two dialogs open with the same voice. */
export function SectionHeader({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-start gap-2.5">
      <Icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* GeneralCalendarPrompt                                               */
/* ------------------------------------------------------------------ */

// Shown while the shared DALI General Calendar isn't on any linked Google
// account. One account → subscribe straight away; several → let the member pick
// which one it lands on.
export function GeneralCalendarPrompt({ links, calendarName }: { links: CalendarLinkDTO[]; calendarName: string }) {
  const fetcher = useFetcher<{ error?: string }>();
  const [picking, setPicking] = useState(false);
  const accounts = links.filter((l) => l.provider === "Google");
  if (accounts.length === 0) return null;

  const subscribe = (linkId: string) =>
    fetcher.submit({ intent: "subscribe-general-calendar", linkId }, { method: "post" });
  const busy = fetcher.state !== "idle";
  const error = fetcher.data?.error;

  return (
    <div
      className={cn(
        "bg-os-accent/10 border border-os-accent/30 px-3 py-2.5 mb-2 flex flex-col gap-2",
        "rounded-os-item",
      )}
    >
      <p className="text-xs text-foreground">Add {calendarName}</p>
      {picking && accounts.length > 1 ? (
        <div className="flex flex-col gap-1">
          {accounts.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={busy}
              onClick={() => subscribe(a.id)}
              className={cn(
                "flex items-center gap-2 border border-border bg-card px-2 py-1.5 text-left text-xs text-foreground hover:bg-muted transition-colors disabled:opacity-60",
                "rounded-os-item",
              )}
            >
              <GoogleIcon />
              <span className="truncate">{a.externalEmail}</span>
            </button>
          ))}
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => (accounts.length === 1 ? subscribe(accounts[0].id) : setPicking(true))}
          className={cn(
            "self-start inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-os-accent text-os-bg hover:bg-os-accent-hover transition-colors disabled:opacity-60",
            "rounded-full",
          )}
        >
          <Plus className="w-3.5 h-3.5" />
          {busy
            ? "Adding…"
            : accounts.length === 1
              ? `Add to ${accounts[0].externalEmail}`
              : "Add DALI calendar"}
        </button>
      )}
      {error && <div className="text-[11px] text-destructive">{error}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* GoogleIcon                                                          */
/* ------------------------------------------------------------------ */

function GoogleIcon() {
  return (
    <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 24 24" fill="none">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.96 10.96 0 001 12c0 1.77.42 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* WorkingHoursCard                                                    */
/* ------------------------------------------------------------------ */

const seedFields = () => ({
  intent: "seed-working-hours",
  days: JSON.stringify(
    defaultWorkingHours().map((d) => ({
      dayOfWeek: d.dayOfWeek,
      segments: d.segments.map((s) => ({
        startMinute: s.startMinute,
        endMinute: s.endMinute,
        location: s.location,
      })),
    })),
  ),
});

export function WorkingHoursCard({
  workingHours,
  hasPersisted,
  hint,
}: {
  workingHours: WhDay[];
  hasPersisted: boolean;
  /** One line under the heading. The card already titles itself, so callers
   *  add context here rather than stacking a second heading above it. */
  hint?: string;
}) {
  const { card, cardPad, iconBtn } = useOsChrome();
  const resetFetcher = useFetcher();
  const toggleFetcher = useFetcher();

  // Stick the intended on/off until the loader agrees. Relying on formData alone
  // twitches the editor shut the moment the fetcher goes idle and before
  // revalidation lands the new hasPersisted — which also reads as "won't open".
  const [optimisticEnabled, setOptimisticEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (optimisticEnabled === null) return;
    if (hasPersisted === optimisticEnabled) setOptimisticEnabled(null);
  }, [hasPersisted, optimisticEnabled]);
  useEffect(() => {
    if (toggleFetcher.state !== "idle" || optimisticEnabled === null) return;
    const err =
      toggleFetcher.data &&
      typeof toggleFetcher.data === "object" &&
      "error" in toggleFetcher.data
        ? (toggleFetcher.data as { error?: unknown }).error
        : null;
    if (err) setOptimisticEnabled(null);
  }, [toggleFetcher.state, toggleFetcher.data, optimisticEnabled]);

  const pendingToggleIntent =
    typeof toggleFetcher.formData?.get("intent") === "string"
      ? (toggleFetcher.formData.get("intent") as string)
      : null;
  const enabled =
    optimisticEnabled ??
    (pendingToggleIntent === "seed-working-hours"
      ? true
      : pendingToggleIntent === "reset-working-hours"
        ? false
        : hasPersisted);
  const seeding = [resetFetcher, toggleFetcher].some(
    (f) => pendingForm(f)?.get("intent") === "seed-working-hours",
  );
  const shownHours = seeding ? defaultWorkingHours() : workingHours;
  const toggleBusy = toggleFetcher.state !== "idle" || resetFetcher.state !== "idle";

  const turnOn = () => {
    setOptimisticEnabled(true);
    // Persist the full Mon–Fri 9–5 default in one shot so the editor opens with
    // sensible values and every day has a real row.
    toggleFetcher.submit(seedFields(), { method: "post" });
  };
  const turnOff = () => {
    setOptimisticEnabled(false);
    toggleFetcher.submit({ intent: "reset-working-hours" }, { method: "post" });
  };

  return (
    <section>
      <div className={cn("flex items-center justify-between", "mb-4")}>
        <div className="min-w-0 pr-3">
          <h3 className="font-heading text-base font-semibold text-foreground">Working hours</h3>
          {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
        </div>
        <div className="flex items-center gap-1">
          {enabled && (
            <>
              <resetFetcher.Form
                method="post"
                onSubmit={(e) => {
                  // Re-seed the default week rather than wiping to "off" — this
                  // button resets hours, it doesn't disable the feature.
                  e.preventDefault();
                  resetFetcher.submit(seedFields(), { method: "post" });
                }}
              >
                <Tooltip content="Reset working hours to defaults">
                  <button
                    type="submit"
                    aria-label="Reset working hours to defaults"
                    disabled={toggleBusy}
                    className={iconBtn}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </resetFetcher.Form>
            </>
          )}
          {/* Master on/off switch */}
          <Toggle
            checked={enabled}
            disabled={toggleBusy}
            aria-label="Working hours enabled"
            onChange={() => (enabled ? turnOff() : turnOn())}
          />
        </div>
      </div>
      {enabled && (
        <div className={cn(card, cardPad, "@container flex flex-col divide-y divide-border")}>
          {shownHours.map((d) => (
            <DayRow key={d.dayOfWeek} day={d} locked={toggleBusy} />
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* LocalSegment type + DayRow                                         */
/* ------------------------------------------------------------------ */

type LocalSegment = { startMinute: number; endMinute: number; location: "InPerson" | "Remote" };

/** `locked`: the week is being seeded or reset, and an edit sent now could land before it
 *  or be wiped by it. */
function DayRow({ day, locked }: { day: WhDay; locked: boolean }) {
  const fetcher = useFetcher();
  // Stick the last submitted segments until the loader catches up — formData
  // alone clears a frame early and the day checkbox / hours twitch back.
  const [optimisticSegments, setOptimisticSegments] = useState<LocalSegment[] | null>(null);
  const [draft, setDraft] = useState<LocalSegment[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = DAY_LABELS[day.dayOfWeek];
  const loaderSegments: LocalSegment[] = day.segments.map((s) => ({
    startMinute: s.startMinute,
    endMinute: s.endMinute,
    location: s.location,
  }));
  const loaderKey = JSON.stringify(loaderSegments);

  useEffect(() => {
    if (optimisticSegments === null) return;
    if (loaderKey === JSON.stringify(optimisticSegments)) {
      setOptimisticSegments(null);
    }
  }, [loaderKey, optimisticSegments]);

  useEffect(() => {
    if (fetcher.state !== "idle" || optimisticSegments === null) return;
    const err =
      fetcher.data && typeof fetcher.data === "object" && "error" in fetcher.data
        ? (fetcher.data as { error?: unknown }).error
        : null;
    if (err) {
      if (optimisticSegments.length) setDraft(optimisticSegments);
      setOptimisticSegments(null);
      setError("Couldn’t save working hours. Please try again.");
    }
  }, [fetcher.state, fetcher.data, optimisticSegments]);

  useEffect(() => {
    if (locked) {
      setDraft(null);
      setOptimisticSegments(null);
      setError(null);
    }
  }, [locked]);

  const segments = draft ?? optimisticSegments ?? loaderSegments;
  const enabled = segments.length > 0;
  const busy = fetcher.state !== "idle" || locked;

  const submitSegments = (next: LocalSegment[]) => {
    setError(null);
    setDraft(null);
    setOptimisticSegments(next);
    fetcher.submit(
      {
        intent: "set-working-segments",
        dayOfWeek: String(day.dayOfWeek),
        segments: JSON.stringify(next),
      },
      { method: "post" },
    );
  };

  const toggleEnabled = () => {
    if (busy) return;
    if (enabled) submitSegments([]);
    else
      submitSegments([
        { startMinute: DEFAULT_WORK_START_MIN, endMinute: DEFAULT_WORK_END_MIN, location: "InPerson" },
      ]);
  };

  const edit = (next: LocalSegment[]) => {
    setDraft(next);
    setError(null);
  };
  const updateSegment = (idx: number, patch: Partial<LocalSegment>) =>
    edit(segments.map((s, i) => (i === idx ? { ...s, ...patch } : s)));

  const save = () => {
    const sorted = [...segments].sort((a, b) => a.startMinute - b.startMinute);
    if (sorted.some((s) => s.startMinute < 0 || s.endMinute < 0)) {
      setError("Choose a start and end time for each segment.");
    } else if (sorted.some((s) => s.startMinute >= s.endMinute)) {
      setError("Each segment must end after it starts.");
    } else if (sorted.some((s, i) => i > 0 && s.startMinute < sorted[i - 1].endMinute)) {
      setError("Segments can’t overlap. Adjust the start or end time.");
    } else {
      submitSegments(sorted);
    }
  };

  return (
    <div className="flex flex-wrap items-start gap-2 py-3 first:pt-0 last:pb-0">
      <button
        type="button"
        onClick={toggleEnabled}
        disabled={busy}
        aria-pressed={enabled}
        aria-label={`${label} enabled`}
        className="flex min-h-9 items-center gap-2 rounded-os-item text-sm font-medium focus-visible:ring-2 focus-visible:ring-os-focus @sm:w-16"
      >
        <span className={cn("flex size-4 items-center justify-center rounded-sm border", enabled ? "border-os-accent bg-os-accent text-os-on-accent" : "border-border bg-background")}>
          {enabled && <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
            <path d="M3 8.5l3.5 3.5L13 5" />
          </svg>}
        </span>
        {label}
      </button>
      {enabled ? (
        <div
          className="flex min-w-0 basis-full flex-col gap-2 @sm:flex-1 @xl:flex-row @xl:flex-wrap @xl:items-start"
          onInputCapture={() => { if (!draft) setDraft(segments); }}
        >
          <div className="flex min-w-0 flex-col gap-2">
            {segments.map((seg, idx) => {
              const name = `${label} segment ${idx + 1}`;
              return (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {(["start", "end"] as const).map((side) => {
                      const isEnd = side === "end";
                      const minute = isEnd ? seg.endMinute : seg.startMinute;
                      return (
                        <div key={side} className="flex min-w-0 items-center gap-1.5">
                          {isEnd && <span className="text-sm text-muted-foreground">–</span>}
                          <TimeField
                            className="w-24 min-w-0"
                            ariaLabel={`${name} ${side}`}
                            placeholder={isEnd ? "End" : "Start"}
                            showIcon={false}
                            endOfDay={isEnd}
                            disabled={busy}
                            value={minute < 0 ? "" : minuteString(minute)}
                            onChange={(time) => {
                              const [h, m] = time.split(":").map(Number);
                              const value = h * 60 + m;
                              updateSegment(idx, isEnd ? { endMinute: value || 1440 } : { startMinute: value });
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1">
                    {(["InPerson", "Remote"] as const).map((location) => {
                      const Icon = location === "InPerson" ? Building2 : Wifi;
                      const title = location === "InPerson" ? "In person" : "Remote";
                      return (
                        <Tooltip key={location} content={title}>
                          <button
                            type="button"
                            aria-label={`${name} ${title}`}
                            aria-pressed={seg.location === location}
                            disabled={busy}
                            onClick={() => updateSegment(idx, { location })}
                            className={cn("rounded-os-item p-2 touch:p-3", seg.location === location ? "bg-os-container text-foreground" : "text-muted-foreground hover:bg-muted")}
                          >
                            <Icon className="size-4" aria-hidden />
                          </button>
                        </Tooltip>
                      );
                    })}
                    {segments.length > 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => edit(segments.filter((_, i) => i !== idx))}
                        aria-label={`Remove ${name}`}
                        className="rounded-os-item p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive touch:p-3"
                      >
                        <X className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 @xl:ml-auto">
            <Button
              type="button" variant="ghost" size="sm"
              disabled={busy || segments.length >= 24}
              aria-label={`Add segment for ${label}`}
              onClick={() => edit([...segments, { startMinute: -1, endMinute: -1, location: "InPerson" }])}
            >
              <Plus className="size-3.5" aria-hidden /> Add segment
            </Button>
            {draft && (
              <div className="ml-auto flex gap-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => { setDraft(null); setError(null); }}>Cancel</Button>
                <Button type="button" size="sm" disabled={busy} onClick={save}>Save {label}</Button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <span className="flex min-h-9 items-center text-sm text-muted-foreground">Unavailable</span>
      )}
      {error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
    </div>
  );
}

function minuteString(minute: number) {
  const hour = Math.floor(minute / 60) % 24;
  return `${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

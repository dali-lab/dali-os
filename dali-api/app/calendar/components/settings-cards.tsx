import { useFetcher } from "react-router";
import { useEffect, useState } from "react";
import { Clock, Plus, X, RotateCcw, Building2, Wifi } from "lucide-react";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { Toggle } from "~/components/ui/Toggle";
import { useDialog } from "~/components/ui/dialog";
import { Tooltip } from "~/components/ui/floating";
import {
  defaultWorkingHours,
  DEFAULT_WORK_START_MIN,
  DEFAULT_WORK_END_MIN,
} from "~/calendar/lib/calendar-defaults";
import { pendingForm } from "~/calendar/lib/fetcher-pending";
import { DAY_LABELS } from "~/calendar/lib/event-block";
import type { CalendarLinkDTO, WhDay } from "~/calendar/lib/types";
import { TextInput } from "~/components/ui/TextInput";
import { Button, buttonClasses } from "~/components/ui/Button";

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
      <Icon className="mt-0.5 size-icon-lg shrink-0 text-muted-foreground" />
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
        "bg-os-accent-ink/10 border border-os-accent-ink/30 px-3 py-2.5 mb-2 flex flex-col gap-2",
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
        <Button
          variant="primary"
          pending={busy}
          onClick={() => (accounts.length === 1 ? subscribe(accounts[0].id) : setPicking(true))}
          className="self-start"
        >
          <Plus className="size-icon-sm" />
          {accounts.length === 1
              ? `Add to ${accounts[0].externalEmail}`
              : "Add DALI calendar"}
        </Button>
      )}
      {error && <div className="text-xs text-destructive">{error}</div>}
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
  const { confirm } = useDialog();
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
  const turnOff = async () => {
    const ok = await confirm({
      title: "Turn off working hours?",
      description: "The hours you set are cleared. Turning it back on starts from Monday to Friday, 9 to 5.",
      confirmLabel: "Turn off",
      tone: "destructive",
    });
    if (!ok) return;
    setOptimisticEnabled(false);
    toggleFetcher.submit({ intent: "reset-working-hours" }, { method: "post" });
  };

  const reset = async () => {
    const ok = await confirm({
      title: "Reset working hours?",
      description: "The hours you set are replaced with Monday to Friday, 9 to 5.",
      confirmLabel: "Reset",
      tone: "destructive",
    });
    if (ok) resetFetcher.submit(seedFields(), { method: "post" });
  };

  return (
    <section>
      <div className={cn("flex items-center justify-between", "mb-4")}>
        {/* Matches the Availability tab's other section headers: a muted glyph
            in the gutter and a sentence-case semibold title, rather than the
            eyebrow + accent-icon pair the older settings cards use. */}
        <div className="flex min-w-0 items-start gap-2.5">
          <Clock className="mt-0.5 size-icon-lg shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Working hours</h2>
            {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {enabled && (
            <>
              <resetFetcher.Form
                method="post"
                onSubmit={(e) => {
                  e.preventDefault();
                  void reset();
                }}
              >
                <Tooltip content="Reset working hours to defaults">
                  <button
                    type="submit"
                    aria-label="Reset working hours to defaults"
                    disabled={toggleBusy}
                    className={iconBtn}
                  >
                    <RotateCcw className="size-icon-sm" />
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
            onChange={() => (enabled ? void turnOff() : turnOn())}
          />
        </div>
      </div>
      {enabled && (
        <div className={cn(card, cardPad, "flex flex-col gap-2")}>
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
  const pending = fetcher.formData;
  const pendingSegments: LocalSegment[] | null = (() => {
    if (!pending) return null;
    if (pending.get("intent") !== "set-working-segments") return null;
    const raw = pending.get("segments");
    if (typeof raw !== "string") return null;
    try {
      return JSON.parse(raw) as LocalSegment[];
    } catch {
      return null;
    }
  })();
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
    if (err) setOptimisticSegments(null);
  }, [fetcher.state, fetcher.data, optimisticSegments]);

  const segments: LocalSegment[] =
    pendingSegments ?? optimisticSegments ?? loaderSegments;

  const enabled = segments.length > 0;
  const busy = fetcher.state !== "idle" || locked;

  const submitSegments = (next: LocalSegment[]) => {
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

  const updateSegment = (idx: number, patch: Partial<LocalSegment>) => {
    if (busy) return;
    const next = segments.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    submitSegments(next);
  };

  const removeSegment = (idx: number) => {
    if (busy) return;
    submitSegments(segments.filter((_, i) => i !== idx));
  };

  const addSegment = () => {
    if (busy) return;
    // Default new segment to start where the last one ends (or 9am if empty).
    const last = segments[segments.length - 1];
    const start = last ? Math.min(last.endMinute, 1380) : DEFAULT_WORK_START_MIN;
    const end = Math.min(start + 60, 1440);
    submitSegments([...segments, { startMinute: start, endMinute: end, location: "InPerson" }]);
  };

  return (
    <div className="flex items-start gap-2">
      <button
        type="button"
        onClick={toggleEnabled}
        disabled={busy}
        className={`mt-1.5 w-4 h-4 rounded-md border flex items-center justify-center transition-colors flex-shrink-0 ${
          enabled ? "bg-os-accent border-os-accent-ink text-os-on-accent" : "border-border bg-os-field"
        }`}
        aria-label={`${DAY_LABELS[day.dayOfWeek]} enabled`}
      >
        {enabled && (
          <svg viewBox="0 0 16 16" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M3 8.5l3.5 3.5L13 5" />
          </svg>
        )}
      </button>
      <span className="mt-1 text-sm font-medium text-foreground w-9 flex-shrink-0">
        {DAY_LABELS[day.dayOfWeek]}
      </span>
      {enabled ? (
        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
          {segments.map((seg, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <TimeField
                valueMin={seg.startMinute}
                onCommit={(min) => updateSegment(idx, { startMinute: min })}
                aria-label={`${DAY_LABELS[day.dayOfWeek]} segment ${idx + 1} start`}
              />
              <span className="text-muted-foreground text-sm">–</span>
              <TimeField
                valueMin={seg.endMinute}
                onCommit={(min) => updateSegment(idx, { endMinute: min })}
                aria-label={`${DAY_LABELS[day.dayOfWeek]} segment ${idx + 1} end`}
              />
              <div className="flex items-center gap-0.5 ml-auto">
                <LocButton
                  active={seg.location === "InPerson"}
                  onClick={() => updateSegment(idx, { location: "InPerson" })}
                  icon={<Building2 className="size-icon-sm" />}
                />
                <LocButton
                  active={seg.location === "Remote"}
                  onClick={() => updateSegment(idx, { location: "Remote" })}
                  icon={<Wifi className="size-icon-sm" />}
                />
              </div>
              {/* With a single segment the day checkbox already removes it
                  (un-checking clears the day), so the delete button only
                  appears when there are multiple segments to pick from. */}
              {segments.length > 1 && (
                <Tooltip content="Remove segment">
                  <button
                    type="button"
                    onClick={() => removeSegment(idx)}
                    aria-label={`Remove ${DAY_LABELS[day.dayOfWeek]} segment ${idx + 1}`}
                    className="p-1 mr-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                  >
                    <X className="size-icon-sm" />
                  </button>
                </Tooltip>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={addSegment}
            className={buttonClasses("secondary", "sm", "self-start")}
          >
            <Plus className="size-icon-sm" /> Add segment
          </button>
        </div>
      ) : (
        <span className="mt-1 text-sm text-muted-foreground italic ml-1">Unavailable</span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* TimeField (local — minOfDay segment time input)                    */
/* ------------------------------------------------------------------ */

function TimeField({
  valueMin,
  onCommit,
  ...rest
}: { valueMin: number; onCommit: (min: number) => void } & React.AriaAttributes) {
  const [text, setText] = useState(formatTime(valueMin));
  // Keep the typed text in sync when the canonical minute changes (toggle on,
  // reset to defaults, another day edit revalidating the week).
  useEffect(() => {
    setText(formatTime(valueMin));
  }, [valueMin]);
  return (
    <div className="relative w-[88px]">
      <TextInput
        {...rest}
        size="sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const parsed = parseTime(text);
          if (parsed === null || parsed === valueMin) {
            setText(formatTime(valueMin));
            return;
          }
          onCommit(parsed);
        }}
        className="pr-6"
      />
      <Clock className="absolute right-1.5 top-1/2 -translate-y-1/2 size-icon-sm text-muted-foreground pointer-events-none" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* formatTime / parseTime                                              */
/* ------------------------------------------------------------------ */

function formatTime(minOfDay: number): string {
  const h = Math.floor(minOfDay / 60);
  const m = minOfDay % 60;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function parseTime(input: string): number | null {
  const m = input.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  const period = m[3]?.toUpperCase();
  if (period === "PM" && h < 12) h += 12;
  if (period === "AM" && h === 12) h = 0;
  return h * 60 + min;
}

/* ------------------------------------------------------------------ */
/* LocButton                                                           */
/* ------------------------------------------------------------------ */

function LocButton({ active, onClick, icon }: { active: boolean; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`p-1.5 rounded-md transition-colors ${
        active ? "bg-os-accent-ink/20 text-os-accent-ink" : "text-muted-foreground hover:bg-muted"
      }`}
    >
      {icon}
    </button>
  );
}

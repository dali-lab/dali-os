import { useMemo, useState } from "react";
import { Calendar } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { PANEL_FIELD, PanelFact, PanelFieldValue } from "~/components/PanelField";
import { cn } from "~/lib/cn";
import { epicSpanOptions, spanHint } from "../deadline";
import { PROPERTY_CHIP } from "../PropertyChip";
import { formatDay, sprintSpanLabel, type FlatSprint } from "../sprints";
import { epicDatesBody } from "../timeline/actions";
import type { LabMilestone } from "../types";

type Dates = { startsAt: string; endsAt: string };

/** The sprints an epic or a story runs in. `fallback` is what its tasks say while nobody has set them. */
export function SprintsField({
  startsAt,
  endsAt,
  sprints,
  milestones,
  todayMs,
  disabled,
  fallback = null,
  chip = false,
  onChange,
  onClear,
}: {
  startsAt: string | null;
  endsAt: string | null;
  sprints: readonly FlatSprint[];
  milestones: readonly Pick<LabMilestone, "title" | "startsOn">[];
  todayMs: number;
  disabled: boolean;
  fallback?: string | null;
  chip?: boolean;
  onChange: (dates: Dates) => void;
  onClear?: () => void;
}) {
  const startMs = startsAt ? Date.parse(startsAt) : null;
  const endMs = endsAt ? Date.parse(endsAt) : null;
  const set = startMs !== null || endMs !== null;
  const label = set ? sprintSpanLabel(startMs, endMs, sprints) : fallback;
  if (disabled) return <PanelFact>{label}</PanelFact>;
  return (
    <Popover
      ariaLabel="Sprints"
      trigger={
        <button type="button" aria-label={`Sprints: ${label ?? "Not scheduled"}`} className={chip ? PROPERTY_CHIP : PANEL_FIELD}>
          {chip ? (
            <>
              <Calendar className="size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
              {label ?? "No dates"}
            </>
          ) : (
            <PanelFieldValue add="Set sprints">{label}</PanelFieldValue>
          )}
        </button>
      }
    >
      {(close) => (
        <SprintsMenu
          startMs={startMs}
          endMs={endMs}
          sprints={sprints}
          milestones={milestones}
          todayMs={todayMs}
          onPick={(span) => {
            onChange(epicDatesBody(span));
            close();
          }}
          onClear={
            onClear && set
              ? () => {
                  onClear();
                  close();
                }
              : undefined
          }
        />
      )}
    </Popover>
  );
}

function SprintsMenu({
  startMs,
  endMs,
  sprints,
  milestones,
  todayMs,
  onPick,
  onClear,
}: {
  startMs: number | null;
  endMs: number | null;
  sprints: readonly FlatSprint[];
  milestones: readonly Pick<LabMilestone, "title" | "startsOn">[];
  todayMs: number;
  onPick: (span: { startMs: number; endMs: number }) => void;
  onClear?: () => void;
}) {
  const options = useMemo(() => epicSpanOptions(sprints, milestones, todayMs), [sprints, milestones, todayMs]);
  const [first, setFirst] = useState<FlatSprint | null>(null);

  const term = useMemo(() => {
    const anchorDay = startMs ?? todayMs;
    const near = sprints.find((s) => anchorDay >= s.startsOn && anchorDay <= s.endsOn) ?? sprints.find((s) => s.startsOn > anchorDay) ?? sprints[sprints.length - 1];
    return near?.termId ?? null;
  }, [sprints, startMs, todayMs]);
  const strip = sprints.filter((s) => s.termId === term);

  const picked = first
    ? { from: first.startsOn, to: first.endsOn }
    : startMs !== null && endMs !== null
      ? { from: startMs, to: endMs }
      : null;
  const inside = (s: FlatSprint) => !!picked && s.endsOn >= picked.from && s.startsOn <= picked.to;
  const chosen = strip.filter(inside);
  const currentStart = sprints.find((s) => todayMs >= s.startsOn && todayMs <= s.endsOn)?.startsOn ?? null;

  function click(s: FlatSprint) {
    if (!first) {
      setFirst(s);
      return;
    }
    const a = first.startsOn <= s.startsOn ? first : s;
    const b = first.startsOn <= s.startsOn ? s : first;
    onPick({ startMs: a.startsOn, endMs: b.endsOn });
  }

  return (
    <div className="flex w-80 flex-col gap-1 p-1">
      {options.length === 0 && strip.length === 0 && (
        <p className="px-2 py-1.5 text-sm text-muted-foreground">No sprints yet. They come from the project's terms.</p>
      )}
      {options.length > 0 && (
        <ul className="flex flex-col" aria-label="Sprint ranges">
          {options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => onPick({ startMs: o.startMs, endMs: o.endMs })}
                className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
              >
                <span className="min-w-0 truncate">{o.label}</span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {strip.length > 0 && (
        <div className="mt-1 flex flex-col gap-2 border-t border-border px-2 pt-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-foreground">Pick sprints</span>
            <span className="text-xs text-muted-foreground">Click the first, then the last</span>
          </div>
          <div className="flex gap-1 overflow-x-auto pb-0.5" role="group" aria-label="Sprints">
            {strip.map((s) => {
              const on = inside(s);
              const end = on && (s === chosen[0] || s === chosen[chosen.length - 1]);
              return (
                <button
                  key={s.startsOn}
                  type="button"
                  aria-label={`Sprint ${s.number}`}
                  aria-pressed={on}
                  onClick={() => click(s)}
                  style={on && !end ? { background: "color-mix(in srgb, var(--os-epic-fill) 45%, transparent)" } : undefined}
                  className={cn(
                    "flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg text-sm font-semibold tabular-nums transition-colors",
                    end ? "bg-[var(--os-epic-fill)] text-[var(--os-epic-ink)]" : on ? "text-foreground" : "text-muted-foreground hover:bg-muted",
                    s.startsOn === currentStart && "underline decoration-os-accent-ink decoration-2 underline-offset-4",
                  )}
                >
                  {s.number}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {first
              ? `Sprint ${first.number} · ${formatDay(first.startsOn)}. Pick the last sprint.`
              : picked
                ? spanHint(picked.from, picked.to, sprints)
                : "Not scheduled"}
          </p>
        </div>
      )}
      {onClear && (
        <button
          type="button"
          onClick={onClear}
          className="flex w-full rounded-md px-2 py-1.5 text-left text-sm text-foreground hover:bg-muted"
        >
          No dates
        </button>
      )}
    </div>
  );
}

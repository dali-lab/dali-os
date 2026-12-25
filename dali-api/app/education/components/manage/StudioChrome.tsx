import { Check, ChevronRight, Map } from "lucide-react";
import { cn } from "~/lib/cn";
import { OFFERING_STAGES, type OfferingStage, STUDIO_GROUPS, type SetupItem, type StudioSection } from "~/education/lib/studio-model";

/** Where the offering is in its life, so the header's primary action makes sense. */
export function LifecycleBar({ stage }: { stage: OfferingStage }) {
  const at = OFFERING_STAGES.indexOf(stage);
  return (
    <ol className="flex gap-1 overflow-x-auto" aria-label="Lifecycle">
      {OFFERING_STAGES.map((s, i) => (
        <li key={s} className="min-w-[96px] flex-1">
          <div className={cn("h-1 rounded-full", i < at ? "bg-muted-foreground/60" : i === at ? "bg-os-accent" : "bg-muted")} />
          <div className={cn("mt-1.5 whitespace-nowrap text-xs", i === at ? "font-bold text-os-accent-ink" : i < at ? "text-muted-foreground" : "text-os-muted")}>
            {s}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** The studio's sections, grouped by when you need them. */
export function StudioRail({
  section,
  badges = {},
  hidden = [],
  onNav,
}: {
  section: StudioSection;
  badges?: Partial<Record<StudioSection, string>>;
  hidden?: StudioSection[];
  onNav: (s: StudioSection) => void;
}) {
  return (
    <nav className="-mx-4 flex gap-4 overflow-x-auto px-4 md:mx-0 md:flex-col md:gap-5 md:overflow-visible md:px-0" aria-label="Studio">
      {STUDIO_GROUPS.map((g) => (
        <div key={g.label} className="flex shrink-0 items-center gap-1 md:flex-col md:items-stretch md:gap-0.5">
          <div className="hidden px-2 pb-1 text-xs font-bold uppercase tracking-widest text-os-muted md:block">{g.label}</div>
          {g.items.filter((it) => !hidden.includes(it.key)).map((it) => (
            <button
              key={it.key}
              type="button"
              onClick={() => onNav(it.key)}
              aria-current={section === it.key ? "true" : undefined}
              className={cn(
                "flex items-center justify-between gap-2 whitespace-nowrap rounded-os-item px-2.5 py-1.5 text-left text-sm transition-colors touch:min-h-[40px]",
                section === it.key ? "bg-muted font-semibold text-foreground" : "text-muted-foreground hover:bg-os-hover hover:text-foreground",
              )}
            >
              {it.label}
              {badges[it.key] && (
                <span className="rounded-full bg-os-accent px-1.5 text-xs font-bold text-os-on-accent">{badges[it.key]}</span>
              )}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** The before-you-publish list. Required items gate Publish; optional ones just show where they live. */
export function SetupChecklist({ items, onNav }: { items: SetupItem[]; onNav: (s: StudioSection) => void }) {
  const done = items.filter((i) => i.done).length;
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Before you publish</h2>
        <span className="text-sm text-muted-foreground">
          {done} of {items.length} done
        </span>
      </div>
      <ul className="mt-4 flex flex-col divide-y divide-border overflow-hidden rounded-os-card bg-card border border-border">
        {items.map((i) => (
          <li key={i.key}>
            <button type="button" onClick={() => onNav(i.to)} className="group flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-os-hover sm:px-5">
              <span
                className={cn(
                  "flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors",
                  i.done ? "bg-os-green text-background" : "border-2 border-dashed",
                  !i.done && (i.optional ? "border-os-container-hi" : "border-os-accent-ink"),
                )}
              >
                {i.done && <Check className="size-icon-sm" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  {i.key === "journey" && <Map className="size-icon-sm text-os-accent-ink" aria-hidden />}
                  {i.label}
                  {i.optional && <span className="text-xs font-normal text-os-muted">Optional</span>}
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">{i.detail}</span>
              </span>
              <ChevronRight className="size-icon shrink-0 text-os-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StudioFact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-l-2 border-border pl-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-semibold text-foreground">{value}</div>
      {note && <div className="mt-0.5 text-xs text-os-muted">{note}</div>}
    </div>
  );
}

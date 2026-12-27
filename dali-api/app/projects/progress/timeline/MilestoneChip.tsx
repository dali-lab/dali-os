import type { CSSProperties, ReactNode } from "react";
import { Circle, CircleCheck } from "lucide-react";
import { Popover } from "~/components/ui/floating/Popover";
import { checklistProgress, type ChecklistState } from "~/core/lib/milestones";
import { cn } from "~/lib/cn";
import { HoverCard } from "./HoverCard";
import type { TimelineMilestone } from "./sources";

export function MilestoneStateIcon({ state, className }: { state: ChecklistState; className?: string }) {
  return state === "done" ? (
    <CircleCheck aria-hidden data-state="done" className={cn("shrink-0 text-os-green", className)} />
  ) : (
    <Circle aria-hidden data-state={state} className={cn("shrink-0 text-muted-foreground", className)} />
  );
}

/** A checklist item ticked with the same circle and check as the milestone itself. */
export function CheckToggle({
  label,
  checked,
  onChange,
  className,
  children,
}: {
  label: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={!onChange}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "group/check flex min-w-0 items-center gap-2 rounded-md text-left text-sm text-foreground transition-colors disabled:cursor-default",
        onChange && "hover:text-foreground/80",
        className,
      )}
    >
      <MilestoneStateIcon
        state={checked ? "done" : "open"}
        className={cn("size-icon", onChange && !checked && "group-hover/check:text-os-green")}
      />
      {children ?? <span className={cn("min-w-0", checked && "text-muted-foreground")}>{label}</span>}
    </button>
  );
}

const CHIP =
  "absolute inset-y-1 z-10 flex gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-muted/50";

export function MilestoneChip({
  milestone: m,
  style,
  compact,
  onToggleCheck,
}: {
  milestone: TimelineMilestone;
  style: CSSProperties;
  compact: boolean;
  onToggleCheck?: (itemId: string, done: boolean) => void;
}) {
  const items = m.entries.flatMap((e) => e.checklist);
  const progress = items.length > 0 ? checklistProgress(items) : null;
  const count = items.length > 0 ? `${items.filter((i) => i.done).length}/${items.length}` : null;
  const icon = <MilestoneStateIcon state={m.state} className="mt-px size-icon-sm" />;
  const body = compact ? (
    <span className="sr-only">{m.title}</span>
  ) : (
    <span className="flex min-w-0 flex-col text-xs font-medium leading-snug text-foreground">
      <span>
        <span data-milestone-title className="line-clamp-2">
          {m.title}
        </span>
        {m.more > 0 && <span className="text-muted-foreground"> +{m.more}</span>}
      </span>
      {(m.due || count) && (
        <span data-milestone-due className="truncate font-normal text-muted-foreground">
          {[m.due, count].filter(Boolean).join(" · ")}
        </span>
      )}
    </span>
  );
  const layout = cn(CHIP, compact ? "items-center justify-center" : "items-start");

  if (items.length === 0) {
    return (
      <HoverCard model={m.hover}>
        <span data-milestone={m.id} style={style} className={layout}>
          {icon}
          {body}
        </span>
      </HoverCard>
    );
  }

  return (
    <Popover
      ariaLabel={`${m.title} checklist`}
      trigger={
        <button type="button" data-milestone={m.id} style={style} className={cn(layout, "cursor-pointer")}>
          {icon}
          {body}
        </button>
      }
    >
      <div data-milestone-checklist className="flex w-64 flex-col gap-3 p-1">
        {m.entries
          .filter((e) => e.checklist.length > 0)
          .map((e) => (
            <div key={e.id} className="flex flex-col gap-2">
              <p className="text-sm font-semibold text-foreground">{e.title}</p>
              <ul className="flex flex-col gap-1.5">
                {e.checklist.map((item) => (
                  <li key={item.id}>
                    <CheckToggle
                      label={item.title}
                      checked={item.done}
                      onChange={onToggleCheck ? (done) => onToggleCheck(item.id, done) : undefined}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        <p className="text-xs text-muted-foreground">
          {m.state === "done" ? "All done." : onToggleCheck ? `${progress}. Tick each item when your team finishes it.` : progress}
        </p>
      </div>
    </Popover>
  );
}

import { DottedName } from "~/components/ui/DottedName";
import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Checkbox } from "~/components/ui/Checkbox";
import type { EventGroup } from "~/lib/webhooks/event-catalog.server";

export function toggleEvent(selected: string[], type: string, on: boolean): string[] {
  return on ? [...new Set([...selected, type])] : selected.filter((t) => t !== type);
}

export function EventPicker({
  groups,
  value,
  onChange,
}: {
  groups: EventGroup[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(groups.map((g) => [g.area, g.events.some((e) => value.includes(e.type))])),
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold text-muted-foreground">Events</span>
        <span className="text-xs text-os-muted">{value.length} chosen</span>
      </div>
      <div className="divide-y divide-border rounded-os-card bg-card border border-border" role="group" aria-label="Events">
        {groups.map((group) => {
          const chosen = group.events.filter((e) => value.includes(e.type)).length;
          const expanded = open[group.area] ?? false;
          const Chevron = expanded ? ChevronDown : ChevronRight;
          return (
            <div key={group.area}>
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen((o) => ({ ...o, [group.area]: !expanded }))}
                className="flex w-full items-center gap-2 px-4 py-3 text-left"
              >
                <Chevron className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                <span className="flex-1 text-sm font-semibold text-foreground">{group.label}</span>
                <span className="text-xs text-os-muted">
                  {chosen} of {group.events.length}
                </span>
              </button>
              {expanded && (
                <ul className="flex flex-col gap-2.5 px-4 pb-3.5 pl-10">
                  {group.events.map((event) => (
                    <li key={event.type} className="flex items-center justify-between gap-3">
                      <Checkbox
                        tone="os"
                        label={event.label}
                        checked={value.includes(event.type)}
                        onChange={(e) => onChange(toggleEvent(value, event.type, e.target.checked))}
                      />
                      <code className="min-w-0 text-right font-mono text-xs text-os-muted wrap-anywhere">
                        <DottedName name={event.type} />
                      </code>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {value.map((type) => (
        <input key={type} type="hidden" name="eventTypes" value={type} />
      ))}
    </div>
  );
}

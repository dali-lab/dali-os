import { cn } from "~/lib/cn";

interface Slot {
  id: string;
  date: string;
  time: string;
}

interface DateGroup {
  date: string;
  slots: Slot[];
}

/** Open interview times under their days, one of them picked. */
export function InterviewSlotPicker({
  groups,
  selectedSlotId,
  onSelect,
}: {
  groups: DateGroup[];
  selectedSlotId?: string | null;
  onSelect: (slot: Slot) => void;
}) {
  if (groups.length === 0) return null;

  return (
    <div className="flex max-h-[60vh] flex-col gap-6 overflow-y-auto">
      {groups.map(({ date, slots }) => (
        <div key={date} role="group" aria-label={date}>
          <h3 className="sticky top-0 z-10 bg-card pb-2 text-sm font-semibold text-foreground">{date}</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {slots.map((slot) => {
              const picked = selectedSlotId === slot.id;
              return (
                <button
                  key={slot.id}
                  type="button"
                  aria-pressed={picked}
                  onClick={() => onSelect(slot)}
                  className={cn(
                    "rounded-os-item border px-4 py-2.5 text-left text-sm text-foreground transition-colors",
                    picked ? "border-os-accent-ink bg-os-accent-ink/5 font-semibold" : "border-border hover:bg-os-hover",
                  )}
                >
                  {slot.time}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export type { Slot, DateGroup };

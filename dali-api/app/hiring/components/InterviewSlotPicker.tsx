import { Button } from "~/components/ui/Button";

/**
 * Shared date-grouped time-slot picker used by the scheduling page and portal views.
 * Renders inside a constrained scroll container with sticky date headers.
 */

interface Slot {
  id: string;
  date: string;
  time: string;
}

interface DateGroup {
  date: string;
  slots: Slot[];
}

interface InterviewSlotPickerProps {
  /** Slots grouped by date. */
  groups: DateGroup[];
  /** Currently selected slot id (selectable variant only). */
  selectedSlotId?: string | null;
  /** Called when a slot is clicked. */
  onSelect: (slot: Slot) => void;
  /** Visual / interaction variant. */
  variant: "schedule" | "selectable";
  /** Per-slot loading id, which shows a spinner on that button (schedule variant). */
  loadingSlotId?: string | null;
  /** Whether all buttons should be disabled (e.g. while a booking request is in-flight). */
  disabled?: boolean;
}

export function InterviewSlotPicker({
  groups,
  selectedSlotId,
  onSelect,
  variant,
  loadingSlotId,
  disabled,
}: InterviewSlotPickerProps) {
  if (groups.length === 0) return null;

  return (
    <div className="max-h-[50vh] sm:max-h-[60vh] overflow-y-auto">
      <div className="space-y-6">
        {groups.map(({ date, slots }) => (
          <div key={date}>
            <h3
              className={`text-sm font-bold mb-2 sticky top-0 z-10 py-1 ${
                variant === "schedule"
                  ? "text-foreground mb-3 bg-background"
                  : "text-foreground bg-background"
              }`}
            >
              {date}
            </h3>
            <div
              className={
                variant === "schedule"
                  ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2"
                  : "grid grid-cols-1 sm:grid-cols-2 gap-2"
              }
            >
              {slots.map((slot) => {
                const isLoading = loadingSlotId === slot.id;
                const isSelected = selectedSlotId === slot.id;

                if (variant === "schedule") {
                  return (
                    <Button
                      key={slot.id}
                      variant="secondary"
                      onClick={() => onSelect(slot)}
                      disabled={disabled}
                      pending={isLoading}
                    >
                      {slot.time}
                    </Button>
                  );
                }

                return (
                  <button
                    key={slot.id}
                    onClick={() => onSelect(slot)}
                    className={`px-4 py-3 rounded-xl text-sm font-medium border-2 transition-all text-left ${
                      isSelected
                        ? "border-os-accent-ink bg-os-accent-ink/5 text-os-accent-ink"
                        : "border-border text-foreground hover:border-os-accent-ink/50"
                    }`}
                  >
                    {slot.time}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export type { Slot, DateGroup, InterviewSlotPickerProps };

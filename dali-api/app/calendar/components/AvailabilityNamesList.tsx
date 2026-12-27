export type AvailabilityNames = Record<"available" | "busy" | "outsideHours" | "unknown", string[]>;

export const NAMES_SHOWN = 5;

export function availabilityCount(names: AvailabilityNames): string {
  const known = names.available.length + names.busy.length + names.outsideHours.length;
  return known > 0 ? `${names.available.length}/${known} free` : "Unknown";
}

export function availabilityGroups(names: AvailabilityNames) {
  return (
    [
      ["Free", names.available],
      ["Busy", names.busy],
      ["Outside working hours", names.outsideHours],
      ["No calendar", names.unknown],
    ] as const
  ).filter(([, list]) => list.length > 0);
}

/** Who can make one time. Past a handful of free people the count speaks for them, so the names left are the ones who can't. */
export function AvailabilityNamesList({ range, names }: { range: string; names: AvailabilityNames }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
        <span>{range}</span>
        <span className="tabular-nums">{availabilityCount(names)}</span>
      </div>
      {availabilityGroups(names)
        .filter(([label, list]) => label !== "Free" || list.length <= NAMES_SHOWN)
        .map(([label, list]) => (
          <p key={label} className="break-words">
            <span className="mr-1.5 font-medium text-muted-foreground">{label}</span>
            {list.slice(0, NAMES_SHOWN).join(", ")}
            {list.length > NAMES_SHOWN && ` +${list.length - NAMES_SHOWN}`}
          </p>
        ))}
    </>
  );
}

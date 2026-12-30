import { personOption, type PersonOption } from "~/components/ui/PersonPicker";
import { useEffect, useMemo, useRef } from "react";
import { Avatar } from "~/components/ui/Avatar";
import { DateField } from "~/components/ui/DateField";
import { Combobox, Select } from "~/components/ui/floating";
import { isSearchableQuery, useLabMemberSearch } from "~/components/meeting-recorder/member-search";
import { DUR, POP_FRAMES, animate } from "~/components/meeting-recorder/motion";
import { cn } from "~/lib/cn";
import { PROPERTY_CHIP, StatusDot, TASK_STATUS_OPTIONS } from "~/projects/progress/PropertyChip";
import type { TaskStatus } from "~/projects/lib/task-board";

export const TASK_CHIP_BASE = "h-7 rounded-full border px-2.5 text-xs font-medium";
export const TASK_CHIP_CLASS = cn(TASK_CHIP_BASE, "border-border bg-card text-foreground");
export const TASK_CHIP_REQUIRED_CLASS = cn(TASK_CHIP_BASE, "border-dashed border-os-amber/60 bg-os-amber/10 text-foreground");
export const TASK_PROPERTY_CHIP = cn(PROPERTY_CHIP, "[&_svg]:hidden");

type RosterPerson = { userId: string; name: string; photoUrl?: string | null };

export function TaskOwnerChip({
  value,
  name,
  roster,
  rosterLabel,
  onChange,
  ariaLabel,
  placeholder = "Add owner",
  className,
  rosterOnly = false,
}: {
  value: string;
  name: string;
  roster: RosterPerson[];
  /** The roster's section name, such as "In this meeting". */
  rosterLabel: string;
  onChange: (userId: string, name: string) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  /** The task takes only people on the roster, so don't search the lab. */
  rosterOnly?: boolean;
}) {
  const swap = useRef<HTMLDivElement>(null);
  const lastOwner = useRef(value);
  useEffect(() => {
    if (lastOwner.current === value) return;
    lastOwner.current = value;
    void animate(swap.current, POP_FRAMES(0.92), DUR.ownerIn);
  }, [value]);
  const { setQuery, query, results } = useLabMemberSearch();

  const people = useMemo<PersonOption[]>(() => {
    const listed = roster.map((r) => ({ id: r.userId, name: r.name, photoUrl: r.photoUrl ?? null, secondary: rosterLabel }));
    const found = results
      .filter((m) => !roster.some((r) => r.userId === m.id))
      .map((m) => ({ id: m.id, name: m.name, photoUrl: m.photoUrl, secondary: "Lab member" }));
    const known: PersonOption[] = [...listed, ...found];
    if (value && !known.some((p) => p.id === value)) {
      known.push({ id: value, name: name || "Assigned", photoUrl: null });
    }
    return known;
  }, [roster, rosterLabel, results, value, name]);

  const selected = people.find((p) => p.id === value);

  return (
    <div ref={swap}>
      <Combobox
        value={value}
        options={people.map(personOption)}
        onChange={(next) => onChange(next, people.find((p) => p.id === next)?.name ?? "")}
        onQueryChange={rosterOnly ? undefined : setQuery}
        ariaLabel={ariaLabel}
        placeholder={placeholder}
        emptyLabel={rosterOnly || isSearchableQuery(query) ? "No matches" : "Type to search lab members"}
        icon={selected ? <Avatar name={selected.name} photoUrl={selected.photoUrl} size="xs" /> : undefined}
        className={className ?? cn("w-48", TASK_CHIP_CLASS)} bare
      />
    </div>
  );
}

export function TaskDueChip({
  value,
  onChange,
  ariaLabel,
  className = "w-36",
  buttonClassName = cn(TASK_CHIP_CLASS, "justify-between"),
  formatValue,
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  buttonClassName?: string;
  formatValue?: (value: string) => string;
}) {
  return (
    <div className={className}>
      <DateField
        mode="date"
        value={value}
        onChange={onChange}
        placeholder="Add date"
        ariaLabel={ariaLabel}
        buttonClassName={buttonClassName} bare
        formatValue={formatValue}
      />
    </div>
  );
}

export function TaskStatusChip({
  value,
  onChange,
  ariaLabel,
  className = TASK_CHIP_CLASS,
}: {
  value: TaskStatus;
  onChange: (status: TaskStatus) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <Select<TaskStatus>
      value={value}
      options={TASK_STATUS_OPTIONS}
      onChange={onChange}
      ariaLabel={ariaLabel}
      triggerIcon={<StatusDot status={value} />}
      insideEditor
      buttonClassName={className} bare
    />
  );
}

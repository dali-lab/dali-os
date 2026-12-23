import { ListFilter } from "lucide-react";
import { personOption } from "~/components/ui/PersonPicker";
import { Popover, MultiSelect, Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { Toggle } from "~/components/ui/Toggle";
import { useProgress } from "./context";
import { useBoardFilters, useProgressView } from "./hooks";
import { NO_STORY, filterFields, type DependencyFilter } from "./state";
import { NO_OFFERING, offeringPickerOptions } from "./offerings";
import { epicOptions } from "./panels/parent";

const ANY = "__any__";

const DEPENDENCY_OPTIONS = [
  { value: "any", label: "Any" },
  { value: "blocked", label: "Blocked" },
  { value: "blocking", label: "Blocking" },
];

export function FilterButton() {
  const { boardKind, options, data } = useProgress();
  const { filters, count, setFilters, clear } = useBoardFilters();
  const fields = filterFields(boardKind);
  const epicFilters = useProgressView().unified;

  return (
    <Popover
      ariaLabel="Filter tasks"
      trigger={
        <Button variant="secondary" size="sm" aria-label={count ? `Filter, ${count} active` : "Filter"}>
          <ListFilter className="h-3.5 w-3.5" aria-hidden />
          Filter
          {count > 0 && (
            <span className="rounded-full bg-os-accent px-1.5 text-[10px] font-semibold tabular-nums text-os-on-accent">
              {count}
            </span>
          )}
        </Button>
      }
    >
      <div className="flex w-64 flex-col gap-3 p-1">
        {fields.includes("owner") && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Owner
            <MultiSelect
              ariaLabel="Owner"
              values={filters.owners}
              options={data.members.map(personOption)}
              onChange={(owners) => setFilters({ owners })}
              placeholder="Anyone"
              emptyLabel="No team members"
            />
          </label>
        )}
        {fields.includes("epic") && (epicFilters || filters.epic) && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Epic
            <Select
              ariaLabel="Epic"
              searchable
              searchPlaceholder="Search epics"
              value={filters.epic ?? ANY}
              options={[{ value: ANY, label: "Any epic" }, ...epicOptions(options.epics, filters.epic)]}
              onChange={(v) => setFilters({ epic: v === ANY ? null : v })}
            />
          </label>
        )}
        {fields.includes("story") && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Story
            <Select
              ariaLabel="Story"
              searchable
              searchPlaceholder="Search stories"
              value={filters.story ?? ANY}
              options={[
                { value: ANY, label: "Any story" },
                ...(epicFilters || filters.story === NO_STORY ? [{ value: NO_STORY, label: "No story" }] : []),
                ...options.stories
                  .filter((s) => !s.archived || s.id === filters.story)
                  .map((s) => ({ value: s.id, label: s.title, edge: "story" as const })),
              ]}
              onChange={(v) => setFilters({ story: v === ANY ? null : v })}
            />
          </label>
        )}
        {fields.includes("offering") && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Offering
            <Select
              ariaLabel="Offering"
              value={filters.offering ?? ANY}
              options={[
                { value: ANY, label: "Any offering" },
                ...offeringPickerOptions(options.offerings, filters.offering).filter((o) => o.value !== NO_OFFERING),
              ]}
              onChange={(v) => setFilters({ offering: v === ANY ? null : v })}
            />
          </label>
        )}
        {fields.includes("overdue") && (
          <Toggle
            tone="os"
            label="Overdue only"
            checked={filters.overdue}
            onChange={(e) => setFilters({ overdue: e.target.checked })}
          />
        )}
        {fields.includes("dependencies") && (
          <div className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Dependencies
            <Segmented
              ariaLabel="Dependencies"
              value={filters.dependencies ?? "any"}
              options={DEPENDENCY_OPTIONS}
              onChange={(v) => setFilters({ dependencies: v === "any" ? null : (v as DependencyFilter) })}
              fullWidth
            />
            <p className="text-[11px] font-normal">Blocked means something it waits on isn't done.</p>
          </div>
        )}
        {data.attention && boardKind === "Standard" && (
          <Toggle
            tone="os"
            label="Needs attention"
            checked={!!filters.attention}
            onChange={(e) => setFilters({ attention: e.target.checked })}
          />
        )}
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" disabled={count === 0} onClick={clear}>
            Clear
          </Button>
        </div>
      </div>
    </Popover>
  );
}

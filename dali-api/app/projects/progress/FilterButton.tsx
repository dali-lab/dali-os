import { ListFilter } from "lucide-react";
import { Popover, MultiSelect, Select } from "~/components/ui/floating";
import { Button } from "~/components/ui/Button";
import { Toggle } from "~/components/ui/Toggle";
import { useProgress } from "./context";
import { useBoardFilters } from "./hooks";
import { filterFields } from "./state";
import { NO_OFFERING, offeringPickerOptions } from "./offerings";

const ANY = "__any__";

export function FilterButton() {
  const { boardKind, options, data } = useProgress();
  const { filters, count, setFilters, clear } = useBoardFilters();
  const fields = filterFields(boardKind);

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
              options={data.members.map((m) => ({ value: m.id, label: m.name }))}
              onChange={(owners) => setFilters({ owners })}
              placeholder="Anyone"
              emptyLabel="No team members"
            />
          </label>
        )}
        {fields.includes("story") && (
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            Story
            <Select
              ariaLabel="Story"
              value={filters.story ?? ANY}
              options={[{ value: ANY, label: "Any story" }, ...options.stories.map((s) => ({ value: s.id, label: s.title }))]}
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
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" disabled={count === 0} onClick={clear}>
            Clear
          </Button>
        </div>
      </div>
    </Popover>
  );
}

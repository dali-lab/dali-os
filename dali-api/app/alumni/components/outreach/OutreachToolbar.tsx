import { useState } from "react";
import { ChevronDown, Pencil, Plus } from "lucide-react";
import { Menu, MenuItem, MenuSeparator } from "~/components/ui/floating";
import { useProgress } from "~/projects/progress/context";
import { useBoardFilters } from "~/projects/progress/hooks";
import { InitiativeDialog } from "./InitiativeDialog";
import { useOutreach } from "./outreach-context";

export function InitiativeFilter() {
  const { data, canEdit } = useProgress();
  const { initiatives } = useOutreach();
  const { filters, setFilters } = useBoardFilters();
  const [dialog, setDialog] = useState<"new" | "edit" | null>(null);
  const current = initiatives.find((i) => i.id === filters.initiative) ?? null;
  const listed = initiatives.filter((i) => !i.archived || i.id === current?.id);

  return (
    <div className="inline-flex items-center" role="group" aria-label="Initiative">
      <Menu
        ariaLabel="Initiative"
        trigger={
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/60"
          >
            {current ? current.title : listed.length === 0 ? "None yet" : "All initiatives"}
            <ChevronDown className="size-icon-sm" aria-hidden />
          </button>
        }
      >
        <MenuItem checked={!current} onSelect={() => setFilters({ initiative: null })}>
          All initiatives
        </MenuItem>
        {listed.map((i) => (
          <MenuItem key={i.id} checked={i.id === current?.id} onSelect={() => setFilters({ initiative: i.id })}>
            {i.title}
          </MenuItem>
        ))}
        {canEdit && <MenuSeparator />}
        {canEdit && current && !current.archived && (
          <MenuItem icon={<Pencil className="size-icon" aria-hidden />} onSelect={() => setDialog("edit")}>
            Edit initiative
          </MenuItem>
        )}
        {canEdit && (
          <MenuItem icon={<Plus className="size-icon" aria-hidden />} onSelect={() => setDialog("new")}>
            New initiative
          </MenuItem>
        )}
      </Menu>
      {dialog && (
        <InitiativeDialog
          initiative={dialog === "edit" ? current : null}
          owners={data.members}
          onClose={() => setDialog(null)}
          onSaved={(id) => dialog === "new" && setFilters({ initiative: id })}
        />
      )}
    </div>
  );
}

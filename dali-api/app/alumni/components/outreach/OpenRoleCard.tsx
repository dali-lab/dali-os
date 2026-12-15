import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { openRoleLabel, type OpenRole } from "~/alumni/lib/outreach-model";

export function OpenRoleCard({
  openRole,
  showInitiative,
  editable,
  onAdd,
}: {
  openRole: OpenRole;
  showInitiative: boolean;
  editable: boolean;
  onAdd: () => void;
}) {
  return (
    <div
      data-testid="open-role-card"
      className="flex flex-col gap-1.5 rounded-os-item border border-dashed border-os-container p-3 text-sm"
    >
      {showInitiative && <span className="truncate text-xs text-muted-foreground">{openRole.initiative.title}</span>}
      <span className="font-medium text-foreground">{openRoleLabel(openRole)}</span>
      {editable && (
        <Button variant="ghost" size="xs" className="self-start" onClick={onAdd}>
          <Plus className="h-3.5 w-3.5" aria-hidden />
          {openRole.open === 1 ? "Add alum" : "Add alums"}
        </Button>
      )}
    </div>
  );
}

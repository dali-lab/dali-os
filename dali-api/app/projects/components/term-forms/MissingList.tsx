import { Button } from "~/components/ui/Button";
import { remindLabel } from "~/forms/lib/form-tracker";

export type MissingPersonView = { userId: string; name: string; email: string | null };

export function MissingList({
  people,
  canManage,
  remindDisabledReason,
  onRemind,
  onAddResponse,
}: {
  people: MissingPersonView[];
  canManage: boolean;
  remindDisabledReason: string | null;
  onRemind: () => void;
  onAddResponse: () => void;
}) {
  if (people.length === 0) {
    return <p className="rounded-os-card bg-os-card px-4 py-8 text-center text-sm text-muted-foreground">Everyone has responded.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      {canManage && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" className="h-8" onClick={onRemind} disabled={remindDisabledReason !== null}>
            {remindLabel(people.length)}
          </Button>
          {remindDisabledReason && <span className="text-xs text-muted-foreground">{remindDisabledReason}</span>}
        </div>
      )}
      <ul className="overflow-hidden rounded-os-card bg-os-card">
        {people.map((p) => (
          <li key={p.userId} className="flex items-center gap-3 border-b border-os-container px-4 py-3 last:border-0">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-foreground">{p.name}</div>
              {p.email && <div className="truncate text-xs text-muted-foreground">{p.email}</div>}
            </div>
            {canManage && (
              <Button variant="ghost" size="xs" onClick={onAddResponse}>
                Add response
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

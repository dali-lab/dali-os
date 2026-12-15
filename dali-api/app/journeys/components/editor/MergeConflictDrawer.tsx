import { useState } from "react";
import { Drawer } from "~/components/ui/Drawer";
import { Segmented } from "~/components/ui/Segmented";
import { buttonClasses } from "~/components/ui/Button";
import type { MergeConflict } from "~/journeys/lib/journey-merge";

type Side = "mine" | "theirs";

export function describeSide(value: unknown): string {
  if (value === undefined || value === null) return "Removed";
  if (typeof value === "string") return value.trim() ? `“${value.length > 90 ? `${value.slice(0, 90)}…` : value}”` : "Empty";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (typeof value === "object" && "title" in (value as object) && typeof (value as { title: unknown }).title === "string") {
    return `“${(value as { title: string }).title.trim() || "Untitled"}”`;
  }
  return "Changed";
}

/** Changes that overlap with someone else's: pick a side for each, then save. */
export function MergeConflictDrawer({
  conflicts,
  onResolve,
}: {
  conflicts: MergeConflict[];
  onResolve: (keepMine: ReadonlySet<string>) => void;
}) {
  const [choice, setChoice] = useState<Record<string, Side>>({});
  const sideOf = (id: string): Side => choice[id] ?? "theirs";
  const mineCount = conflicts.filter((c) => sideOf(c.id) === "mine").length;

  return (
    <Drawer
      open
      onClose={() => onResolve(new Set())}
      title="Resolve overlapping changes"
      width={480}
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-os-muted">
            {mineCount === 0 ? "Keeping everyone else's version." : `Keeping your version of ${mineCount} of ${conflicts.length}.`}
          </p>
          <button type="button" className={buttonClasses("primary", "md")} onClick={() => onResolve(new Set(conflicts.filter((c) => sideOf(c.id) === "mine").map((c) => c.id)))}>
            Apply and save
          </button>
        </div>
      }
    >
      <p className="px-5 pt-4 text-sm text-os-grey">
        Someone saved changes to the same things you were editing. Everything else was merged for you.
      </p>
      <ul className="divide-y divide-os-container">
        {conflicts.map((c) => (
          <li key={c.id} className="space-y-2 px-5 py-4">
            <p className="text-sm font-medium text-foreground">{c.label}</p>
            <Segmented<Side>
              ariaLabel={`Which version of ${c.label}`}
              value={sideOf(c.id)}
              onChange={(side) => setChoice((prev) => ({ ...prev, [c.id]: side }))}
              options={[
                { value: "theirs", label: "Theirs" },
                { value: "mine", label: "Yours" },
              ]}
            />
            <p className="text-xs text-os-muted">
              {sideOf(c.id) === "mine" ? "Yours: " : "Theirs: "}
              {describeSide(sideOf(c.id) === "mine" ? c.mine : c.theirs)}
            </p>
          </li>
        ))}
      </ul>
    </Drawer>
  );
}

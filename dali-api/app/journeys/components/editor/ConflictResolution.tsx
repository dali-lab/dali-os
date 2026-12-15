import { useEffect, useState } from "react";
import { buttonClasses } from "~/components/ui/Button";
import { MergeConflictDialog } from "~/journeys/components/editor/MergeConflictDialog";
import type { MergeConflict } from "~/journeys/lib/journey-merge";

export function ConflictResolution({ conflicts, onResolve }: { conflicts: MergeConflict[]; onResolve: (keepMine: ReadonlySet<string>) => void }) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => setDismissed(false), [conflicts]);
  if (dismissed) {
    return (
      <button type="button" onClick={() => setDismissed(false)} className={buttonClasses("secondary", "md")}>
        Resolve conflict
      </button>
    );
  }
  return <MergeConflictDialog conflicts={conflicts} onResolve={onResolve} onClose={() => setDismissed(true)} />;
}

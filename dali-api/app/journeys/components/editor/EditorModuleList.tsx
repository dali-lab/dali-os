import { AlertTriangle } from "lucide-react";
import { cn } from "~/lib/cn";
import { moduleItemCount, moduleTitle } from "~/journeys/lib/journey";
import type { Journey } from "~/journeys/lib/types";

export function EditorModuleList({
  journey,
  selectedId,
  issueCounts,
  onSelect,
}: {
  journey: Journey;
  selectedId: string | null;
  issueCounts: Record<string, number>;
  onSelect: (moduleId: string) => void;
}) {
  if (journey.modules.length === 0) {
    return <p className="px-4 py-3 text-sm text-os-muted">No modules yet. Add the first one.</p>;
  }
  return (
    <ol className="space-y-1">
      {journey.modules.map((mod, i) => {
        const issues = issueCounts[mod.id] ?? 0;
        const count = moduleItemCount(mod);
        const selected = mod.id === selectedId;
        return (
          <li key={mod.id}>
            <button
              type="button"
              onClick={() => onSelect(mod.id)}
              aria-pressed={selected}
              className={cn(
                "flex w-full items-center gap-3 rounded-os-item px-4 py-2.5 text-left transition-colors",
                selected ? "bg-os-card shadow-[0_0_0_1px_var(--color-os-container)]" : "hover:bg-os-hover",
              )}
            >
              <span className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums text-os-muted">{i + 1}</span>
              <span className="h-5 w-px shrink-0 bg-os-container" aria-hidden />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{moduleTitle(mod)}</span>
              <span className="shrink-0 text-xs text-os-muted">
                {count} {count === 1 ? "item" : "items"}
              </span>
              {issues > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-os-amber">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  {issues}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

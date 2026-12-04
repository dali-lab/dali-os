import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "~/lib/cn";
import { getModuleStatus, moduleTitle } from "~/journeys/lib/journey";
import type { Journey, JourneyModule } from "~/journeys/lib/types";
import { ModuleContents } from "./ModulePreviewPanel";
import { StatusChip } from "./StatusChip";

function itemCount(mod: JourneyModule) {
  return mod.pages.length + (mod.slides?.length ? 1 : 0) + (mod.lab || mod.studio ? 1 : 0) + (mod.quiz ? 1 : 0);
}

/** The journey's modules as collapsible cards, an alternative to the map. */
export function ModuleListView({
  journey,
  basePath,
  completed,
  openAll = false,
}: {
  journey: Journey;
  basePath: string;
  completed: ReadonlySet<string>;
  openAll?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ol className="space-y-4">
      {journey.modules.map((mod, i) => {
        const status = getModuleStatus(mod, completed, openAll);
        const open = !collapsed.has(mod.id);
        const count = itemCount(mod);
        return (
          <li key={mod.id} className="rounded-os-card bg-os-card">
            <button
              type="button"
              onClick={() => toggle(mod.id)}
              aria-expanded={open}
              className={cn(
                "flex w-full items-center gap-3 rounded-t-os-card px-5 py-4 text-left transition-colors hover:bg-os-hover",
                !open && "rounded-b-os-card",
              )}
            >
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-os-muted transition-transform", !open && "-rotate-90")} aria-hidden />
              <span className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums text-os-muted">{i + 1}</span>
              <span className="h-5 w-px shrink-0 bg-os-container" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-semibold">{moduleTitle(mod)}</span>
              <span className="shrink-0 text-xs text-os-muted">
                {count} {count === 1 ? "item" : "items"}
              </span>
              <StatusChip status={status} />
            </button>
            {open && (
              <div className="border-t border-os-container px-5 pb-5 pt-4">
                {mod.summary && <p className="text-sm leading-6 text-os-grey">{mod.summary}</p>}
                <ModuleContents basePath={basePath} module={mod} locked={status === "locked"} className={cn(mod.summary && "mt-3")} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

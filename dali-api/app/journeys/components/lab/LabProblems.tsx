import { CircleX, TriangleAlert } from "lucide-react";
import type { Problem } from "~/journeys/lib/lab-lint";
import { lineAt } from "./problem-ranges";

export function LabProblems({ code, problems, onSelect }: { code: string; problems: Problem[]; onSelect: (problem: Problem) => void }) {
  if (problems.length === 0) return null;
  return (
    <section aria-label="Problems" className="max-h-36 shrink-0 overflow-y-auto border-t border-os-container bg-os-bg py-1">
      <ul>
        {problems.map((p, i) => {
          const Icon = p.severity === "error" ? CircleX : TriangleAlert;
          return (
            <li key={i}>
              <button
                type="button"
                onClick={() => onSelect(p)}
                className="flex w-full items-start gap-2 px-4 py-1 text-left text-xs text-foreground transition-colors hover:bg-os-hover"
              >
                <Icon
                  className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${p.severity === "error" ? "text-destructive" : "text-os-amber"}`}
                  aria-label={p.severity === "error" ? "Error" : "Warning"}
                />
                <span className="min-w-0 flex-1">{p.message}</span>
                <span className="shrink-0 tabular-nums text-os-muted">Line {lineAt(code, p.from)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

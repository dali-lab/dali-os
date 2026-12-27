import { CircleX, TriangleAlert } from "lucide-react";
import type { Problem } from "~/journeys/lib/lab-lint";
import { fileType } from "./editor/languages";

export interface Cursor {
  line: number;
  column: number;
  selected: number;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export function EditorStatus({ path, cursor, problems }: { path: string; cursor: Cursor; problems: Problem[] }) {
  const errors = problems.filter((p) => p.severity === "error").length;
  const warnings = problems.length - errors;
  return (
    <footer
      aria-label="Editor status"
      className="flex h-7 shrink-0 items-center gap-4 border-t border-border bg-os-nav px-4 text-xs tabular-nums text-muted-foreground"
    >
      <span className="flex items-center gap-1">
        <CircleX className="size-icon-sm" aria-hidden />
        {count(errors, "error")}
      </span>
      <span className="flex items-center gap-1">
        <TriangleAlert className="size-icon-sm" aria-hidden />
        {count(warnings, "warning")}
      </span>
      <span className="ml-auto">
        Line {cursor.line}, column {cursor.column}
        {cursor.selected > 0 && ` (${cursor.selected} selected)`}
      </span>
      <span>{fileType(path).label}</span>
    </footer>
  );
}

import { useEffect, useMemo, useState } from "react";
import { Button } from "~/components/ui/Button";
import { SkeletonText } from "~/components/ui/Skeleton";
import { cn } from "~/lib/cn";
import type { VersionChangeRow, VersionChanges as Changes } from "~/collab/version-changes.server";

export type CompareWith = "previous" | "current";

const CONTEXT = 2;
const SMALLEST_FOLD = 3;

const KIND_LABELS: Record<Exclude<VersionChangeRow["kind"], "same">, string> = {
  changed: "Changed",
  added: "Added",
  removed: "Removed",
  moved: "Moved",
};
const KIND_CLASS: Record<VersionChangeRow["kind"], string> = {
  same: "border-transparent",
  changed: "border-accent-teal bg-accent-teal/10",
  added: "border-accent-teal bg-accent-teal/20",
  removed: "border-transparent bg-os-well text-muted-foreground line-through",
  moved: "border-accent-teal",
};

type Part = { fold: false; row: VersionChangeRow; key: number } | { fold: true; rows: VersionChangeRow[]; key: number };

/** Keeps two unchanged blocks on each side of a change and folds the rest. */
export function foldUnchanged(rows: VersionChangeRow[]): Part[] {
  const near = rows.map((_, i) => rows.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((r) => r.kind !== "same"));
  const parts: Part[] = [];
  for (let i = 0; i < rows.length; ) {
    let end = i;
    while (end < rows.length && !near[end]) end++;
    if (end - i >= SMALLEST_FOLD) {
      parts.push({ fold: true, rows: rows.slice(i, end), key: i });
      i = end;
    } else {
      parts.push({ fold: false, row: rows[i]!, key: i });
      i++;
    }
  }
  return parts;
}

export function changeSummary(rows: VersionChangeRow[]): string {
  const parts = (["changed", "added", "removed", "moved"] as const).flatMap((kind) => {
    const count = rows.filter((r) => r.kind === kind).length;
    return count > 0 ? [`${count} ${kind}`] : [];
  });
  return parts.join(", ") || "No changes";
}

export function useVersionChanges(versionId: string | null, against: CompareWith) {
  const [state, setState] = useState<{ key: string; changes: Changes | null; failed: boolean } | null>(null);
  const key = `${versionId}:${against}`;
  useEffect(() => {
    if (!versionId) return;
    const ctrl = new AbortController();
    fetch(`/api/collab/versions/${versionId}/changes?with=${against}`, { credentials: "same-origin", signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((changes: Changes) => setState({ key, changes, failed: false }))
      .catch((e) => {
        if (e.name !== "AbortError") setState({ key, changes: null, failed: true });
      });
    return () => ctrl.abort();
  }, [versionId, against, key]);
  return state?.key === key ? state : null;
}

function Row({ row }: { row: VersionChangeRow }) {
  const note = row.kind === "moved" ? "Moved" : row.formatting ? "Formatting changed" : null;
  return (
    <div
      data-change={row.kind}
      className={cn("rounded-md border-l-[3px] px-3 py-1.5", KIND_CLASS[row.kind])}
      style={row.depth > 0 ? { marginLeft: `${row.depth * 1.5}rem` } : undefined}
    >
      {row.kind !== "same" && !note && <span className="sr-only">{KIND_LABELS[row.kind]}</span>}
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
      <div
        className="bn-container prose prose-sm max-w-none text-inherit [&>*]:my-0 [&_del]:text-muted-foreground [&_ins]:bg-accent-teal/35 [&_ins]:no-underline [&_del+ins]:ml-1"
        dangerouslySetInnerHTML={{ __html: row.html }}
      />
    </div>
  );
}

function Fold({ rows }: { rows: VersionChangeRow[] }) {
  const [open, setOpen] = useState(false);
  if (open) return rows.map((row, i) => <Row key={i} row={row} />);
  return (
    <div className="flex items-center gap-3 py-1 before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Show {rows.length} unchanged blocks
      </Button>
    </div>
  );
}

export function VersionChanges({ result, against }: { result: ReturnType<typeof useVersionChanges>; against: CompareWith }) {
  const rows = result?.changes?.rows;
  const parts = useMemo(() => (rows ? foldUnchanged(rows) : []), [rows]);
  if (!result) return <SkeletonText lines={6} label="Loading changes" />;
  if (result.failed) return <p className="text-sm text-muted-foreground">Couldn't load the changes. Choose Document to see this version.</p>;
  if (!rows) {
    return (
      <p className="text-sm text-muted-foreground">
        {against === "previous"
          ? "This is the oldest saved version, so there is nothing before it to compare with."
          : "There is no current document to compare with."}
      </p>
    );
  }
  if (rows.every((r) => r.kind === "same")) {
    return (
      <p className="text-sm text-muted-foreground">
        {against === "previous" ? "Nothing changed since the previous version." : "Nothing has changed since this version."}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-2 text-foreground">
      {parts.map((part) => (part.fold ? <Fold key={part.key} rows={part.rows} /> : <Row key={part.key} row={part.row} />))}
    </div>
  );
}

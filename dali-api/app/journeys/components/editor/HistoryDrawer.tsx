import { useEffect } from "react";
import { useFetcher } from "react-router";
import { Pencil, RotateCcw, Rocket, History } from "lucide-react";
import { Drawer } from "~/components/ui/Drawer";
import { Avatar } from "~/components/ui/Avatar";
import { Spinner } from "~/components/ui/Spinner";
import { buttonClasses } from "~/components/ui/Button";
import type { RevisionEntry } from "~/journeys/lib/journeys.server";

const KIND = {
  edit: { label: "Edited", icon: Pencil },
  publish: { label: "Published", icon: Rocket },
  restore: { label: "Restored an earlier version", icon: RotateCcw },
} as const;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The draft's edit history: who changed what and when, with a way back to any earlier state. */
export function HistoryDrawer({
  open,
  onClose,
  historyPath,
  canRestore,
  onRestore,
}: {
  open: boolean;
  onClose: () => void;
  historyPath: string;
  canRestore: boolean;
  onRestore: (revisionId: string) => void;
}) {
  const fetcher = useFetcher<{ revisions?: RevisionEntry[]; error?: string }>();
  useEffect(() => {
    if (open) fetcher.load(historyPath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, historyPath]);
  const revisions = fetcher.data?.revisions;

  return (
    <Drawer open={open} onClose={onClose} title="Edit history" width={480}>
      {!revisions && !fetcher.data?.error && (
        <div className="grid place-items-center py-16">
          <Spinner label="Loading history" size="lg" />
        </div>
      )}
      {fetcher.data?.error && <p className="p-5 text-sm text-destructive">{fetcher.data.error}</p>}
      {revisions && revisions.length === 0 && (
        <div className="flex flex-col items-center gap-2 px-6 py-16 text-center text-sm text-muted-foreground">
          <History className="size-icon-xl text-os-muted" aria-hidden />
          Changes you and others make will show up here.
        </div>
      )}
      {revisions && revisions.length > 0 && (
        <ol className="divide-y divide-border">
          {revisions.map((r, i) => {
            const { label, icon: Icon } = KIND[r.kind];
            return (
              <li key={r.id} className="px-5 py-4">
                <div className="flex items-center gap-2 text-sm">
                  <Icon className="size-icon shrink-0 text-os-muted" aria-hidden />
                  <span className="font-medium text-foreground">
                    {r.kind === "publish" && r.versionNumber ? `Published version ${r.versionNumber}` : label}
                  </span>
                  <span className="ml-auto shrink-0 text-xs text-os-muted">{when(r.createdAt)}</span>
                </div>
                {r.author && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Avatar photoUrl={r.author.photoUrl} name={r.author.name} size="xs" />
                    {r.author.name}
                  </p>
                )}
                {r.changes.length > 0 ? (
                  <ul className="mt-2 space-y-0.5 text-sm text-foreground/85">
                    {r.changes.slice(0, 6).map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                    {r.changes.length > 6 && <li className="text-os-muted">and {r.changes.length - 6} more</li>}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-os-muted">{i === revisions.length - 1 ? "Earliest saved version" : "No visible changes"}</p>
                )}
                {canRestore && i > 0 && (
                  <button type="button" onClick={() => onRestore(r.id)} className={buttonClasses("ghost", "sm", "mt-2")}>
                    <RotateCcw className="size-icon-sm" aria-hidden />
                    Restore this version
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Drawer>
  );
}

import type { ReactNode } from "react";
import { SectionHeading } from "~/components/SectionHeading";
import { formatDateTime, fullName, UNKNOWN_LABEL } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";

type Author = { firstName: string | null; lastName: string | null };
type Version = { id: string; versionNumber: number; createdAt: Date | string; createdBy: Author | null };

export function nextVersionNumber(versions: { versionNumber: number }[]): number {
  return Math.max(0, ...versions.map((v) => v.versionNumber)) + 1;
}

const ROW = "flex w-full flex-col gap-0.5 rounded-os-item border px-3 py-2 text-left text-xs text-muted-foreground transition-colors";
const CHOSEN = "border-transparent bg-muted";

/** Saved versions of a rubric or an agreement, newest first, with the draft on top while one is open. */
export function VersionList<V extends Version>({
  versions,
  selectedId,
  drafting,
  onSelect,
  draftAction,
}: {
  versions: V[];
  selectedId: string | null;
  drafting: boolean;
  onSelect: (id: string) => void;
  /** Sits under a version while a draft is open, such as Restore. */
  draftAction?: (version: V) => ReactNode;
}) {
  const tz = useUserTimeZone();
  const newestFirst = [...versions].sort((a, b) => b.versionNumber - a.versionNumber);
  return (
    <>
      <SectionHeading title="Version history" />
      {drafting && (
        <div className={cn(ROW, CHOSEN)} aria-current="true">
          <span className="text-sm font-medium text-foreground">Version {nextVersionNumber(versions)}</span>
          <span>Not saved yet</span>
        </div>
      )}
      {newestFirst.map((v) => {
        const chosen = !drafting && v.id === selectedId;
        return (
          <div key={v.id}>
            <button
              type="button"
              onClick={() => onSelect(v.id)}
              aria-current={chosen || undefined}
              className={cn(ROW, chosen ? CHOSEN : "border-border bg-card hover:bg-os-card-hover")}
            >
              <span className="text-sm font-medium text-foreground">Version {v.versionNumber}</span>
              <span>{formatDateTime(v.createdAt, tz)}</span>
              <span className="truncate">{(v.createdBy && fullName(v.createdBy)) || UNKNOWN_LABEL}</span>
            </button>
            {drafting && draftAction && <div className="px-3 pt-1">{draftAction(v)}</div>}
          </div>
        );
      })}
      {versions.length === 0 && !drafting && <p className="text-sm text-muted-foreground">No versions yet.</p>}
    </>
  );
}

import { SkeletonRows } from "~/components/ui/Skeleton";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, X } from "lucide-react";
import { Modal, ModalHeader, ModalCancel } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { SearchInput } from "~/components/ui/SearchInput";
import { Z } from "~/components/ui/z";
import {
  fetchNotebookRows,
  notebookStats,
  notebookWhoLabel,
  type NotebookListState,
  type NotebookRow,
  type PickedNotebook,
} from "~/components/notebooks/notebook-picker";
import { IconButton } from "~/components/ui/IconButton";

export type { NotebookRow, PickedNotebook };

/**
 * Pick one notebook the viewer can edit: suggested ones (this series' default,
 * one that holds its notes, one in the project, one for the same guests) first,
 * then the rest by most recent note.
 */
export function NotebookPicker({
  open,
  onClose,
  onPick,
  newRow,
  projectId,
  meetingId,
  space,
  heading = "Add to a notebook",
  excludeId,
  currentId,
  preloaded,
  variant = "dialog",
  fileable = false,
  showWho,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (notebook: PickedNotebook) => void;
  /** A first row that starts a new notebook instead of picking one. */
  newRow?: { label: string; onNew: () => void };
  projectId?: string | null;
  meetingId?: string | null;
  /** Limits the list to notebooks in one workspace. */
  space?: { workspaceType: string; workspaceId: string | null } | null;
  heading?: string;
  /** A notebook that can't be picked (the one being merged away). */
  excludeId?: string;
  /** The notebook the note is already in: listed, but can't be picked. */
  currentId?: string;
  /** The list for an empty search, already loaded by the caller; a typed search still fetches. */
  preloaded?: NotebookListState;
  /** "panel" renders the picker as a plain pane for a host that grows
   *  sideways (ModalSidePanel) instead of stacking a dialog. */
  variant?: "dialog" | "panel";
  /** Lists only notebooks the viewer could also share, each with who can open it. */
  fileable?: boolean;
  /** Shows who can open each notebook; on by default for a fileable list. */
  showWho?: boolean;
}) {
  const titleId = useId();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [fetched, setFetched] = useState<NotebookListState>({ rows: [], status: "loading" });
  const usePreloaded = !!preloaded && query.trim() === "";

  useEffect(() => {
    if (!open || usePreloaded) return;
    let cancelled = false;
    setFetched((f) => ({ ...f, status: "loading" }));
    const timer = setTimeout(async () => {
      try {
        const rows = await fetchNotebookRows(query, { projectId, meetingId, space, fileable });
        if (!cancelled) setFetched({ rows, status: "ready" });
      } catch {
        if (!cancelled) setFetched((f) => ({ ...f, status: "error" }));
      }
    }, query ? 200 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, usePreloaded, query, projectId, meetingId, space?.workspaceType, space?.workspaceId, fileable]);

  // A pane has no Modal to take initialFocusRef, so it focuses its own search.
  useEffect(() => {
    if (variant === "panel") searchRef.current?.focus();
  }, [variant]);

  const { rows, status } = usePreloaded ? preloaded : fetched;
  const offered = rows.filter((r) => r.id !== excludeId);
  const suggested = offered.filter((r) => r.suggested);
  const recent = offered.filter((r) => !r.suggested);

  if (typeof document === "undefined") return null;

  const listBody = (
    <div className="min-h-[8rem] flex-1 overflow-y-auto rounded-md border border-border">
      {newRow && (
        <button
          type="button"
          onClick={newRow.onNew}
          className="flex w-full items-center gap-2 border-b border-border px-3 py-2 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
        >
          <Plus className="size-icon shrink-0 text-muted-foreground" aria-hidden />
          {newRow.label}
        </button>
      )}
      {status === "loading" && rows.length === 0 && (
        <SkeletonRows label="Loading notebooks" className="px-3" />
      )}
      {status === "error" && (
        <p className="px-3 py-6 text-center text-sm text-destructive">Couldn't load notebooks. Close this and try again.</p>
      )}
      {status === "ready" && offered.length === 0 && (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">
          {query.trim() ? "No notebooks match." : "You have no notebooks yet."}
        </p>
      )}
      <NotebookGroup label="Suggested" rows={suggested} currentId={currentId} onPick={onPick} showWho={showWho ?? fileable} />
      <NotebookGroup label="Recent" rows={recent} currentId={currentId} onPick={onPick} showWho={showWho ?? fileable} />
    </div>
  );

  const body = (
    <>
      <SearchInput
        ref={searchRef}
        size="sm"
        containerClassName="mb-3"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search notebooks"
        aria-label="Search notebooks"
      />
      {listBody}
    </>
  );

  if (variant === "panel") {
    // No header of its own: the hosting card's header carries the title, and
    // closing the host is how the chooser is dismissed.
    return (
      <section aria-label={heading} className="flex h-full min-h-0 flex-col">
        {body}
      </section>
    );
  }

  return createPortal(
    <Modal
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={searchRef}
      layer={Z.tooltip}
      containerClassName={modalCardClass("small", "flex flex-col max-h-[80vh]")}
    >
      <ModalHeader titleId={titleId} title={heading} onClose={onClose} />
      {body}
      <div className="mt-4 flex items-center justify-end gap-3">
        <ModalCancel onCancel={onClose} />
      </div>
    </Modal>,
    document.body,
  );
}

/** The slim header a picker wears inside a side pane, where the pane's host
 *  owns the dialog chrome. */
export function PanelHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <IconButton label="Close" icon={X} size="md" onClick={onClose} />
    </div>
  );
}

function NotebookGroup({
  label,
  rows,
  currentId,
  onPick,
  showWho,
}: {
  label: string;
  rows: NotebookRow[];
  currentId?: string;
  onPick: (notebook: PickedNotebook) => void;
  showWho: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={label}>
      <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">{label}</p>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              disabled={row.id === currentId}
              onClick={() =>
                onPick({
                  id: row.id,
                  title: row.title,
                  path: row.path,
                  workspaceType: row.workspaceType,
                  workspaceId: row.workspaceId,
                  parentPageId: row.parentPageId,
                  ...(row.who ? { who: row.who } : {}),
                })
              }
              className="flex w-full flex-col px-3 py-2 text-left text-sm text-foreground transition-colors enabled:hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="truncate">{row.title}</span>
              <span className="truncate text-xs text-muted-foreground">
                {row.path} · {notebookStats(row)}
              </span>
              {row.id === currentId ? (
                <span className="truncate text-xs text-muted-foreground">Already here</span>
              ) : (
                showWho &&
                notebookWhoLabel(row.who) && (
                  <span className="truncate text-xs text-muted-foreground">{notebookWhoLabel(row.who)}</span>
                )
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

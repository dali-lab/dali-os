import { quoted } from "~/lib/confirm-copy";
import { SkeletonRows } from "~/components/ui/Skeleton";
import { HardDrive } from "lucide-react";
import { FilterBar, choiceFilter } from "~/components/FilterBar";
import { FileText, ClipboardList, Paperclip, Folder, Trash2, RotateCcw, X } from "lucide-react";
import { useState, useEffect, useMemo } from "react";
import { LocationLink } from "~/components/drive/LocationLink";
import { locateFolder, type LocatableScope } from "~/components/drive/location";
import { restoredToast } from "~/components/drive/action-toast";
import { restoreFromTrashRequest } from "~/components/drive/trash-batch";
import { driveErrorFrom } from "~/components/drive/move-item";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Modal } from "~/components/Modal";
import { LoadMore } from "~/components/ui/Pager";
import { fetchCursorPage, useLoadMore } from "~/hooks/useLoadMore";
import { modalCardClass } from "~/components/os-chrome";
import { Button } from "~/components/ui/Button";
import { itemCount } from "~/components/drive/move-batch";


export const trashKey = (item: { type: string; id: string }) => `${item.type}:${item.id}`;

export type TrashItem = {
  id: string;
  type: "doc" | "folder" | "file" | "form";
  title: string;
  parentFolderId: string | null;
  archivedAt: string;
  /** Items that were trashed with this one and come back with it. */
  inside?: number;
  drive?: string;
};


const ALL_DRIVES = "all";

export function trashDriveOptions(scopes: Array<{ id: string }>): Array<{ value: string; label: string }> {
  const has = (test: (id: string) => boolean) => scopes.some((s) => test(s.id));
  return [
    ...(has((id) => id === "mine") ? [{ value: "mine", label: "My Drive" }] : []),
    ...(has((id) => id === "lab" || id === "mentorship") ? [{ value: "lab", label: "Lab-wide" }] : []),
    ...(has((id) => id === "core") ? [{ value: "core", label: "Core" }] : []),
    ...(has((id) => id === "projects" || id === "projects-all") ? [{ value: "projects", label: "Projects" }] : []),
    ...(has((id) => id === "education") ? [{ value: "education", label: "Education" }] : []),
  ];
}

export function trashUrl(drive: string, cursor?: string): string {
  const params = new URLSearchParams();
  if (drive !== ALL_DRIVES) params.set("drive", drive);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return `/api/drive/trash${query ? `?${query}` : ""}`;
}

export function insideLabel(item: Pick<TrashItem, "title" | "inside">): string {
  const name = item.title || "Untitled";
  return item.inside ? `${name} and ${itemCount(item.inside)} inside` : name;
}

export function TrashPanel({
  scopes,
  onNavigate,
  onClose,
  onRevalidate,
  dialog,
  toast,
}: {
  scopes: LocatableScope[];
  onNavigate: (scopeId: string, folderId: string | null) => void;
  onClose: () => void;
  onRevalidate: () => void;
  dialog: ReturnType<typeof useDialog>;
  toast: ReturnType<typeof useToast>;
}) {
  const [first, setFirst] = useState<{ items: TrashItem[]; nextCursor: string | null; retentionDays?: number | null }>({ items: [], nextCursor: null });
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drive, setDrive] = useState(ALL_DRIVES);
  const [reload, setReload] = useState(0);
  const driveOptions = useMemo(() => trashDriveOptions(scopes), [scopes]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    setRemoved(new Set());
    fetchCursorPage<TrashItem>(trashUrl(drive))
      .then((page) => live && setFirst(page))
      .catch((err) => live && setError(err instanceof Error ? err.message : "Failed to load trash"))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [drive, reload]);

  const { items: loaded, pager } = useLoadMore<TrashItem>({
    items: first.items,
    nextCursor: first.nextCursor,
    fetchPage: (cursor) => fetchCursorPage<TrashItem>(trashUrl(drive, cursor)),
    idOf: trashKey,
    resetKey: `${drive}:${reload}`,
  });
  const items = loaded.filter((item) => !removed.has(trashKey(item)));

  function dropLocally(item: TrashItem) {
    setRemoved((prev) => new Set(prev).add(trashKey(item)));
  }

  async function restore(item: TrashItem) {
    const res = await restoreFromTrashRequest(item);
    if (res.ok) {
      const outcome = (await res.json().catch(() => ({}))) as { restoredFolders?: number; rehomedTo?: unknown };
      const withInside = item.inside ? ` with ${itemCount(item.inside)} from inside it` : "";
      toast.success(
        outcome.rehomedTo
          ? `${restoredToast([item.title])}${withInside} at the top of its drive, because its folder is still in Trash`
          : `${restoredToast([item.title])}${withInside}`,
      );
      dropLocally(item);
      onRevalidate();
    } else {
      toast.error((await driveErrorFrom(res)) ?? "Couldn't restore");
    }
  }

  async function purge(item: TrashItem) {
    const confirmed = await dialog.confirm({
      title: `Delete ${quoted(item.title, "this item")} permanently?`,
      description: item.inside ? `This also deletes the ${itemCount(item.inside)} inside it. This can't be undone.` : "This can't be undone.",
      tone: "destructive",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const fd = new FormData();
    fd.set("intent", "purge");
    fd.set("type", item.type);
    fd.set("id", item.id);
    const res = await fetch("/api/drive/trash", { method: "POST", body: fd, credentials: "include" });
    if (res.ok) {
      toast.success("Deleted permanently");
      dropLocally(item);
      onRevalidate();
    } else {
      toast.error((await driveErrorFrom(res)) ?? "Couldn't delete");
    }
  }

  async function emptyAll() {
    const confirmed = await dialog.confirm({
      title: drive === ALL_DRIVES ? "Empty trash?" : `Empty trash for ${driveOptions.find((o) => o.value === drive)?.label ?? "this drive"}?`,
      description: "Everything in Trash that you can delete is removed for good. This can't be undone.",
      tone: "destructive",
      confirmLabel: "Empty",
    });
    if (!confirmed) return;
    const fd = new FormData();
    fd.set("intent", "empty");
    if (drive !== ALL_DRIVES) fd.set("drive", drive);
    const res = await fetch("/api/drive/trash", { method: "POST", body: fd, credentials: "include" });
    if (!res.ok) {
      toast.error((await driveErrorFrom(res)) ?? "Couldn't empty Trash");
      return;
    }
    const out = (await res.json().catch(() => ({}))) as { items?: number; skipped?: number; reason?: string | null; more?: boolean };
    if ((out.items ?? 0) > 0) toast.success(`Deleted ${itemCount(out.items!)} permanently`);
    if (out.skipped) toast.error(`${itemCount(out.skipped)} could not be deleted${out.reason ? `: ${out.reason}` : ""}`);
    if (out.more) toast.info("There is more in Trash. Empty it again to continue.");
    setReload((n) => n + 1);
    onRevalidate();
  }

  function trashItemIcon(type: TrashItem["type"]) {
    switch (type) {
      case "folder": return <Folder className="size-icon text-os-accent-ink/80 shrink-0" />;
      case "form": return <ClipboardList className="size-icon text-muted-foreground shrink-0" />;
      case "file": return <Paperclip className="size-icon text-muted-foreground shrink-0" />;
      default: return <FileText className="size-icon text-muted-foreground shrink-0" />;
    }
  }

  const titleId = "trash-panel-title";

  return (
    <Modal open onClose={onClose} labelledBy={titleId}
      containerClassName={modalCardClass("large", "max-h-[80vh] flex flex-col")}
    >
      <div className="flex items-center justify-between mb-4">
        <h2 id={titleId} className="text-base font-semibold text-foreground flex items-center gap-2">
          <Trash2 className="size-icon text-muted-foreground" /> Trash
        </h2>
        <button type="button" aria-label="Close trash" onClick={onClose} className="rounded-md p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground">
          <X className="size-icon" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 mb-3">
        <div data-testid="trash-drive-filter">
          <FilterBar
            columns={[
              choiceFilter({
                key: "drive",
                label: "Drive",
                icon: HardDrive,
                value: drive === ALL_DRIVES ? null : drive,
                options: driveOptions,
                onChange: (next) => setDrive(next ?? ALL_DRIVES),
              }),
            ]}
          />
        </div>
        <Button type="button" variant="secondary" data-testid="trash-empty" disabled={items.length === 0} onClick={() => void emptyAll()}>
          Empty trash
        </Button>
      </div>
      {first.retentionDays ? (
        <p className="text-xs text-muted-foreground mb-3">Items in Trash are deleted after {first.retentionDays} days.</p>
      ) : null}
      {loading && <SkeletonRows rows={4} label="Loading trash" />}
      {error && <p className="text-sm text-destructive py-2">{error}</p>}
      {!loading && !error && items.length === 0 && !pager.hasMore && (
        <p className="text-sm text-muted-foreground italic py-8 text-center">Trash is empty.</p>
      )}
      {!loading && !error && (items.length > 0 || pager.hasMore) && (
        <div className="flex flex-col gap-0.5 overflow-y-auto flex-1 -mx-1 px-1">
          {items.map((item) => (
            <div
              key={`${item.type}:${item.id}`}
              className="flex items-center gap-2 px-2 py-2.5 rounded-lg hover:bg-muted/40 group md:gap-3 md:px-3"
            >
              {trashItemIcon(item.type)}
              <span className="flex-1 min-w-0">
                <span className="text-sm font-medium text-foreground truncate block">{insideLabel(item)}</span>
                <span className="text-xs text-muted-foreground">
                  Deleted {new Date(item.archivedAt).toLocaleDateString()}
                </span>
              </span>
              <span className="hidden w-44 shrink-0 min-w-0 md:flex">
                <LocationLink location={locateFolder(scopes, item.parentFolderId)} onNavigate={onNavigate} />
              </span>
              <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 touch:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={() => void restore(item)}
                  title="Restore"
                  className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground touch:min-h-[40px] touch:min-w-[40px]"
                >
                  <RotateCcw className="size-icon-sm" /> <span className="max-md:sr-only">Restore</span>
                </button>
                <button
                  type="button"
                  onClick={() => void purge(item)}
                  title="Delete permanently"
                  className="inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs text-destructive hover:bg-destructive/10 touch:min-h-[40px] touch:min-w-[40px]"
                >
                  <Trash2 className="size-icon-sm" /> <span className="max-md:sr-only">Delete</span>
                </button>
              </div>
            </div>
          ))}
          <LoadMore {...pager} />
        </div>
      )}
    </Modal>
  );
}

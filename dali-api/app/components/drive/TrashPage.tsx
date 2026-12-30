import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ClipboardList, FileText, Folder, HardDrive, MoreHorizontal, Paperclip, RotateCcw, Trash2 } from "lucide-react";
import { restoredToast } from "~/components/drive/action-toast";
import { locateFolder, type LocatableScope } from "~/components/drive/location";
import { LocationLink } from "~/components/drive/LocationLink";
import { itemCount } from "~/components/drive/move-batch";
import { driveSpaceIcon } from "~/components/drive/filter-icons";
import { driveErrorFrom } from "~/components/drive/move-item";
import { restoreFromTrashRequest } from "~/components/drive/trash-batch";
import { FilterBar, choiceFilter, filterCountText } from "~/components/FilterBar";
import { PageTitle } from "~/components/PageTitle";
import { Button } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Menu } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Notice } from "~/components/ui/Notice";
import { LoadMore } from "~/components/ui/Pager";
import { SkeletonRows } from "~/components/ui/Skeleton";
import { ROWS_CLASS, Table } from "~/components/ui/Table";
import { useToast } from "~/components/ui/toast";
import { useSearchParamState } from "~/hooks/useSearchParamState";
import { fetchCursorPage, useLoadMore } from "~/hooks/useLoadMore";
import { quoted } from "~/lib/confirm-copy";
import { formatDateShort } from "~/lib/display";
import { relativeTime } from "~/lib/relative-time";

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
  /** The project or course it was in. */
  driveName?: string;
};

const ALL_DRIVES = "all";

export function trashDriveOptions(scopes: Array<{ id: string }>): Array<{ value: "mine" | "lab" | "core" | "projects" | "education"; label: string }> {
  const has = (test: (id: string) => boolean) => scopes.some((s) => test(s.id));
  return [
    ...(has((id) => id === "mine") ? [{ value: "mine" as const, label: "My Drive" }] : []),
    ...(has((id) => id === "lab" || id === "mentorship") ? [{ value: "lab" as const, label: "Lab" }] : []),
    ...(has((id) => id === "core") ? [{ value: "core" as const, label: "Core" }] : []),
    ...(has((id) => id === "projects" || id === "projects-all") ? [{ value: "projects" as const, label: "Projects" }] : []),
    ...(has((id) => id === "education") ? [{ value: "education" as const, label: "Education" }] : []),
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

const DRIVE_NAMES: Record<string, string> = { mine: "My Drive", lab: "Lab", core: "Core", project: "Projects", education: "Education" };

/** The day an item leaves Trash for good. */
export function goneForGood(archivedAt: string, retentionDays: number): string {
  return new Date(new Date(archivedAt).getTime() + retentionDays * 86_400_000).toISOString();
}

export function TrashPage({
  scopes,
  onNavigate,
  onRevalidate,
}: {
  scopes: LocatableScope[];
  onNavigate: (scopeId: string, folderId: string | null) => void;
  onRevalidate: () => void;
}) {
  const dialog = useDialog();
  const toast = useToast();
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 250 });
  const [first, setFirst] = useState<{ items: TrashItem[]; nextCursor: string | null; retentionDays?: number | null }>({ items: [], nextCursor: null });
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [driveParam, setDrive] = useSearchParamState("drive");
  const drive = driveParam || ALL_DRIVES;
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
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((item) => (item.title || "Untitled").toLowerCase().includes(q)) : items;
  const narrowed = q.length > 0 || drive !== ALL_DRIVES;
  const { retentionDays } = first;

  function whereWas(item: TrashItem): ReactNode {
    const location = locateFolder(scopes, item.parentFolderId);
    if (location) return <LocationLink location={location} onNavigate={onNavigate} />;
    return item.driveName ?? DRIVE_NAMES[(item.drive ?? "").split(":")[0]] ?? "";
  }

  function dropLocally(item: TrashItem) {
    setRemoved((prev) => new Set(prev).add(trashKey(item)));
  }

  async function restore(item: TrashItem) {
    const res = await restoreFromTrashRequest(item).catch(() => null);
    if (res?.ok) {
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
      toast.error((res && (await driveErrorFrom(res))) ?? "Couldn't restore");
    }
  }

  async function purge(item: TrashItem) {
    const confirmed = await dialog.confirm({
      title: `Delete ${quoted(item.title, "this item")} for good?`,
      description: item.inside ? `This also deletes the ${itemCount(item.inside)} inside it. This can't be undone.` : "This can't be undone.",
      tone: "destructive",
      confirmLabel: "Delete",
    });
    if (!confirmed) return;
    const fd = new FormData();
    fd.set("intent", "purge");
    fd.set("type", item.type);
    fd.set("id", item.id);
    const res = await fetch("/api/drive/trash", { method: "POST", body: fd, credentials: "include" }).catch(() => null);
    if (res?.ok) {
      toast.success("Deleted for good");
      dropLocally(item);
      onRevalidate();
    } else {
      toast.error((res && (await driveErrorFrom(res))) ?? "Couldn't delete");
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
    const res = await fetch("/api/drive/trash", { method: "POST", body: fd, credentials: "include" }).catch(() => null);
    if (!res?.ok) {
      toast.error((res && (await driveErrorFrom(res))) ?? "Couldn't empty Trash");
      return;
    }
    const out = (await res.json().catch(() => ({}))) as { items?: number; skipped?: number; reason?: string | null; more?: boolean };
    if ((out.items ?? 0) > 0) toast.success(`Deleted ${itemCount(out.items!)} for good`);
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

  return (
    <div data-testid="drive-trash" className="flex min-w-0 flex-col gap-3">
      <PageTitle hidden>Trash</PageTitle>
      <div data-testid="trash-filters">
        <FilterBar
          search={{ value: query, onChange: setQuery, placeholder: "Search Trash" }}
          columns={[
            choiceFilter({
              key: "drive",
              label: "Drive",
              icon: HardDrive,
              value: drive === ALL_DRIVES ? null : drive,
              options: driveOptions.map((o) => ({ ...o, icon: driveSpaceIcon(o.value) })),
              onChange: (next) => setDrive(next ?? ""),
            }),
          ]}
          count={loading ? undefined : filterCountText(shown.length, items.length, ["item", "items"])}
          end={
            <Button
              variant="secondary"
              data-testid="trash-empty"
              disabledReason={!loading && items.length === 0 && "There is nothing to delete"}
              disabled={loading}
              onClick={() => void emptyAll()}
            >
              Empty trash
            </Button>
          }
        />
      </div>
      {retentionDays ? (
        <p className="text-sm text-muted-foreground">Items in Trash are deleted for good after {retentionDays} days.</p>
      ) : null}
      {loading && <SkeletonRows rows={4} label="Loading trash" />}
      {error && <Notice tone="danger">{error}</Notice>}
      {!loading && !error && shown.length === 0 && !pager.hasMore && (
        <div className={ROWS_CLASS}>
          {narrowed ? (
            <NoResults
              title="Nothing in Trash matches"
              onClear={() => {
                setQuery("");
                setDrive("");
              }}
            />
          ) : (
            <EmptyState art="all-ticked" title="Trash is empty">
              Things you delete from Drive wait here, so you can put them back.
            </EmptyState>
          )}
        </div>
      )}
      {!loading && !error && (shown.length > 0 || pager.hasMore) && (
        <>
          {shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {q ? "Nothing matches so far. Load more to keep looking." : "Load more to see the rest of Trash."}
            </p>
          ) : (
          <Table>
            <thead>
              <tr>
                <th>Name</th>
                <th className="hidden md:table-cell">Was in</th>
                <th className="hidden md:table-cell">Deleted</th>
                {retentionDays ? <th className="hidden md:table-cell">Gone for good</th> : null}
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((item) => {
                const gone = retentionDays ? formatDateShort(goneForGood(item.archivedAt, retentionDays)) : null;
                return (
                  <tr key={trashKey(item)} data-testid={`trash-item-${item.id}`}>
                    <td className="w-full max-w-0">
                      <span className="flex min-w-0 items-center gap-3">
                        {trashItemIcon(item.type)}
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-foreground">{insideLabel(item)}</span>
                          <span className="block truncate text-xs text-muted-foreground md:hidden">
                            Deleted {relativeTime(item.archivedAt)}
                            {gone && `, gone for good ${gone}`}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td className="hidden max-w-[220px] truncate whitespace-nowrap text-muted-foreground md:table-cell">{whereWas(item)}</td>
                    <td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{relativeTime(item.archivedAt)}</td>
                    {gone && <td className="hidden whitespace-nowrap text-muted-foreground md:table-cell">{gone}</td>}
                    <td>
                      <span className="flex items-center justify-end gap-1">
                        <Button variant="secondary" size="sm" onClick={() => void restore(item)}>
                          <RotateCcw className="size-icon-sm" aria-hidden />
                          Restore
                        </Button>
                        <Menu
                          align="right"
                          ariaLabel="Item actions"
                          trigger={<IconButton label={`Actions for ${item.title || "item"}`} icon={MoreHorizontal} />}
                        >
                          <Menu.Item icon={<Trash2 className="size-icon-sm" />} destructive onSelect={() => void purge(item)}>
                            Delete for good
                          </Menu.Item>
                        </Menu>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          )}
          <LoadMore {...pager} />
        </>
      )}
    </div>
  );
}

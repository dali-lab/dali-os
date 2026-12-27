import { useState, type ReactNode } from "react";
import { useNavigate, useRevalidator } from "react-router";
import { Copy, FolderInput, FolderSearch, Trash2 } from "lucide-react";
import { ACTION_TOAST_MS, restoredToast, trashedToast } from "~/components/drive/action-toast";
import { FolderPicker } from "~/components/drive/FolderPicker";
import { driveErrorFrom } from "~/components/drive/move-item";
import { restoreFromTrashRequest } from "~/components/drive/trash-batch";
import { useDriveDestinations } from "~/components/drive/use-drive-destinations";
import { useMovePage } from "~/components/drive/use-move-page";
import { useSidePanel } from "~/components/side-panel/use-side-panel";
import { PageBarMenuItems } from "~/components/shell/page-bar-slot";
import type { PageMenuItems } from "~/components/shell/page-menu";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { revealInDriveHref, workspaceDriveScope } from "~/drive/lib/drive-crumbs";
import { pageOpenHref } from "~/drive/lib/page-href";

type OpenItem = {
  id: string;
  title: string;
  /** What Trash files it under. */
  type: "doc" | "form" | "file";
  workspaceType: string;
  workspaceId?: string | null;
};

/** The Drive folder to land in once the open item is gone. */
export function driveHomeOf({ workspaceType, workspaceId }: Pick<OpenItem, "workspaceType" | "workspaceId">): string {
  const scope = workspaceDriveScope(workspaceType) ?? "lab";
  const inside = (scope === "projects" || scope === "education") && workspaceId ? `&folder=${workspaceId}` : "";
  return `/drive?scope=${scope}${inside}`;
}

/**
 * The rows every open Drive item has in its ⋯ menu, in one order: Duplicate,
 * Move to, Show in Drive, then Delete. The server decides who may do each.
 */
type ItemMenuOptions = {
  item: OpenItem;
  /** "document", "deck", "form": what the Delete row calls it. */
  noun: string;
  /** Moving and deleting. */
  canManage: boolean;
  /** Which editor a copy opens in. Leave out where there is no copying. */
  copyKind?: "FreeForm" | "Whiteboard" | "Slides";
  /** Said in a confirm before deleting, when more than the item itself stops working. */
  askFirst?: string | null;
};

export function useItemMenu({ item, noun, canManage, copyKind, askFirst }: ItemMenuOptions): { rows: PageMenuItems; picker: ReactNode } {
  const toast = useToast();
  const dialog = useDialog();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { panel, close } = useSidePanel();
  const inPanel = panel?.type === "doc" && panel.id === item.id;
  const [moveOpen, setMoveOpen] = useState(false);
  const movable = item.type !== "file";

  const destinations = useDriveDestinations({
    enabled: moveOpen,
    movingIds: [item.id],
    onError: () => {
      toast.error("Couldn't load destinations.");
      setMoveOpen(false);
    },
  });
  const { pickerProps } = useMovePage({
    pageId: item.id,
    title: item.title,
    current: { type: item.workspaceType, id: item.workspaceId },
    rows: destinations.rows,
    onMoved: () => {
      setMoveOpen(false);
      revalidator.revalidate();
    },
  });

  async function duplicate() {
    const res = await fetch(`/api/pages/${item.id}/duplicate`, { method: "POST", credentials: "include" }).catch(() => null);
    if (!res?.ok) {
      toast.error((res && (await driveErrorFrom(res))) || `Couldn't duplicate the ${noun}`);
      return;
    }
    const { id, inMyDrive } = (await res.json()) as { id: string; inMyDrive?: boolean };
    if (inMyDrive) toast.info("The copy is in your My Drive");
    navigate(pageOpenHref(copyKind, id));
  }

  async function restore(from: string | null) {
    const res = await restoreFromTrashRequest(item).catch(() => null);
    if (!res?.ok) {
      toast.error("Couldn't undo that");
      return;
    }
    toast.info(restoredToast([item.title]));
    if (from) navigate(from);
    else revalidator.revalidate();
  }

  async function remove() {
    if (
      askFirst &&
      !(await dialog.confirm({ title: `Delete “${item.title}”?`, description: askFirst, confirmLabel: "Delete", tone: "destructive" }))
    ) {
      return;
    }
    const from = inPanel ? null : window.location.pathname + window.location.search;
    const res = await fetch("/api/drive/items", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "trash", item: { type: item.type === "doc" ? "page" : item.type, id: item.id } }),
    }).catch(() => null);
    if (!res?.ok) {
      toast.error((res && (await driveErrorFrom(res))) || `Couldn't delete the ${noun}`);
      return;
    }
    toast.success(trashedToast([item]), {
      duration: ACTION_TOAST_MS,
      actions: [{ label: "Undo", onClick: () => void restore(from) }],
    });
    if (inPanel) {
      close();
      revalidator.revalidate();
    } else {
      navigate(driveHomeOf(item));
    }
  }

  return {
    rows: [
      copyKind && { group: "place", key: "duplicate", label: "Duplicate", icon: Copy, onSelect: () => void duplicate() },
      canManage && movable && { group: "place", key: "move", label: "Move to…", icon: FolderInput, onSelect: () => setMoveOpen(true) },
      movable && { group: "place", key: "reveal", label: "Show in Drive", icon: FolderSearch, to: revealInDriveHref(item.id) },
      canManage && {
        group: "end",
        key: "delete",
        label: `Delete ${noun}`,
        icon: Trash2,
        destructive: true,
        safety: askFirst ? "asks" : "undo",
        onSelect: () => void remove(),
      },
    ],
    picker: moveOpen && destinations.status === "ready" && (
      <FolderPicker open heading={`Move “${item.title}”`} {...pickerProps} onClose={() => setMoveOpen(false)} />
    ),
  };
}

export function ItemMenu(options: ItemMenuOptions) {
  const { rows, picker } = useItemMenu(options);
  return (
    <>
      <PageBarMenuItems items={rows} />
      {picker}
    </>
  );
}

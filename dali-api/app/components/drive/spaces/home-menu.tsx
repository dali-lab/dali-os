import { createContext, useContext, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { BesideContext } from "~/components/drive/beside";
import { downloadItems } from "~/components/drive/download-files";
import { itemMenuItems, RowActionsMenu } from "~/components/drive/RowActionsMenu";
import type { RowActions } from "~/components/drive/row-types";
import type { ScopeActions } from "~/components/drive/scope-actions";
import { ShareDialog, type ShareTarget } from "~/components/sharing/ShareDialog";
import { useOpenBeside, useSidePanel } from "~/components/side-panel/use-side-panel";
import { ContextMenu } from "~/components/ui/floating";
import type { useDialog } from "~/components/ui/dialog";
import type { useToast } from "~/components/ui/toast";
import type { DriveTreeScope } from "~/drive/lib/drive-scopes.server";
import { ALL_PROJECTS_SPACE_KEY } from "~/drive/lib/drive-spaces";
import { revealInDriveHref } from "~/drive/lib/drive-crumbs";
import type { DriveItem } from "~/drive/lib/drive.server";
import type { HomeItem, HomePlace } from "~/drive/lib/space-ui";

type HomeMenuActions = {
  actionsFor: (place: HomePlace) => RowActions;
  onToggleFavorite: (item: DriveItem) => void;
};

const HomeMenuContext = createContext<HomeMenuActions | null>(null);

/** A Home row as the Drive item its actions work on. */
export function homeDriveItem(item: HomeItem, place: HomePlace): DriveItem {
  const shared = {
    id: item.id,
    title: item.title,
    parentFolderId: place.parentFolderId,
    iconEmoji: item.iconEmoji ?? null,
    updatedAt: new Date(item.at),
    href: item.href,
    can: place.can,
    favorited: place.favorited,
  };
  if (item.kind === "folder" || item.kind === "form") return { ...shared, type: item.kind };
  if (item.kind === "file") return { ...shared, type: "file", iconEmoji: null, contentType: item.contentType };
  return { ...shared, type: "doc", isWhiteboard: item.kind === "whiteboard", isSlides: item.kind === "slides", isNotebook: item.notebook === true };
}

/** Where a Home item is listed in Drive, selected. A page asks the server, which knows its folders and limits. */
export function showInDriveHref(item: DriveItem, place: HomePlace): string {
  if (item.type !== "file") return revealInDriveHref(item.id);
  const params = new URLSearchParams({ scope: place.scope });
  if (place.parentFolderId) params.set("folder", place.parentFolderId);
  params.set("select", item.id);
  if (place.scope === "projects" || place.scope === "education") params.set("term", "all");
  return `/drive?${params}`;
}

/** The drive that lists the item, with its contents loaded, so a move or copy starts from where it really is. */
export async function locateHomeItem(
  item: DriveItem,
  place: HomePlace,
  ensure: (ids: string[]) => Promise<Map<string, DriveTreeScope>>,
): Promise<{ scopeId: string; item: DriveItem }> {
  const ids = place.scope === "projects" ? ["projects", ALL_PROJECTS_SPACE_KEY] : [place.scope];
  const loaded = await ensure(ids);
  for (const scopeId of ids) {
    const listed = loaded.get(scopeId)?.items.find((i) => i.id === item.id);
    if (listed) return { scopeId, item: listed };
  }
  return { scopeId: place.scope, item };
}

/** Everything the ⋯ and right-click menus on Home do, through the same actions as the rest of Drive. */
export function HomeMenuProvider({
  scopeActions,
  ensure,
  requestMove,
  requestCopy,
  onToggleFavorite,
  onChanged,
  dialog,
  toast,
  children,
}: {
  scopeActions: (scopeId: string) => ScopeActions | undefined;
  ensure: (ids: string[]) => Promise<Map<string, DriveTreeScope>>;
  requestMove: (scopeId: string, item: DriveItem) => Promise<void>;
  requestCopy: (scopeId: string, item: DriveItem) => Promise<void>;
  onToggleFavorite: (item: DriveItem) => void;
  onChanged: () => void;
  dialog: ReturnType<typeof useDialog>;
  toast: ReturnType<typeof useToast>;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const openBeside = useOpenBeside();
  const activeId = useSidePanel().panel?.id ?? null;
  const beside = useMemo(() => ({ open: openBeside, activeId }), [openBeside, activeId]);
  const [share, setShare] = useState<{ target: ShareTarget; changed: boolean } | null>(null);

  const actionsFor = (place: HomePlace): RowActions => {
    const actions = scopeActions(place.scope);
    return {
      readOnly: !actions,
      onRename: async (item) => {
        const title = await dialog.prompt({ title: `Rename “${item.title || "Untitled"}”`, label: "Name", defaultValue: item.title, confirmLabel: "Rename" });
        if (title) await actions?.rename(item, title);
      },
      onDelete: (item) => void actions?.remove(item),
      onRequestMove: async (item) => {
        const at = await locateHomeItem(item, place, ensure);
        await requestMove(at.scopeId, at.item);
      },
      onRequestCopy: async (item) => {
        const at = await locateHomeItem(item, place, ensure);
        await requestCopy(at.scopeId, at.item);
      },
      onDownload: (item) => void downloadItems([item], { toast, open: (url) => window.location.assign(url) }),
      onShowInDrive: (item) => void navigate(showInDriveHref(item, place)),
      onShare: (item) =>
        setShare({
          changed: false,
          target:
            item.type === "file"
              ? { kind: "file", id: item.id, title: item.title || "Untitled" }
              : { kind: "page", id: item.id, title: item.title || "Untitled", workspaceType: SHARE_WORKSPACE[place.scope] },
        }),
    };
  };

  return (
    <BesideContext.Provider value={beside}>
      <HomeMenuContext.Provider value={{ actionsFor, onToggleFavorite }}>{children}</HomeMenuContext.Provider>
      {share && (
        <ShareDialog
          key={share.target.id}
          target={share.target}
          open
          onChanged={() => setShare((s) => s && { ...s, changed: true })}
          onClose={() => {
            if (share.changed) onChanged();
            setShare(null);
          }}
        />
      )}
    </BesideContext.Provider>
  );
}

const SHARE_WORKSPACE: Record<HomePlace["scope"], string> = {
  mine: "Member",
  shared: "Member",
  lab: "Lab",
  core: "Core",
  projects: "Project",
  education: "EducationOffering",
};

/** The menu for one Home item: `button` is its ⋯, `wrap` adds right-click to the row or card. Both do nothing where there are no actions. */
export function useHomeItemMenu(item: HomeItem, onOpen: (href: string) => void, { card = false } = {}): { button: ReactNode; wrap: (row: ReactElement) => ReactNode } {
  const menu = useContext(HomeMenuContext);
  if (!menu || !item.place) return { button: undefined, wrap: (row) => row };
  const driveItem = homeDriveItem(item, item.place);
  const actions = menu.actionsFor(item.place);
  const open = () => onOpen(item.href);
  return {
    button: <RowActionsMenu item={driveItem} actions={actions} onOpen={open} onToggleFavorite={menu.onToggleFavorite} card={card} />,
    wrap: (row) => (
      <ContextMenu ariaLabel="Item actions" items={itemMenuItems(driveItem, actions, open, menu.onToggleFavorite)}>
        {row}
      </ContextMenu>
    ),
  };
}

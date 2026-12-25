// ManagedEditorShell — reusable chrome for Drive's "managed" (versioned)
// editors: agreements, rubrics (future), and any surface that has an immutable
// version history alongside a live collab working draft.
//
// What it provides:
//   • Page-bar slots: status, actions, overflow rows and click-to-rename on the title crumb
//   • Version sidebar slot: scrollable version list with "New version" button
//   • "Restore this version" affordance: seeds the collab room from a past version
//   • Unsaved-changes guard: warns before leaving while a "new version" draft
//     is in progress (collab autosave covers the working draft; this guard is
//     for the explicit "Save Version" workflow gate)
//
// Styled with os tokens (os-accent, muted, card, border).

import { cn } from "~/lib/cn";
import {
  type ReactNode,
  useEffect,
} from "react";
import { useSubmit } from "react-router";
import { RotateCcw } from "lucide-react";
import { SaveStatus, type SaveState } from "~/components/ui/SaveStatus";
import { useDialog } from "~/components/ui/dialog";
import { PageTitle } from "~/components/PageTitle";
import { PageBarMenuItems, PageBarPortal, PageBarTitle } from "~/components/shell/page-bar-slot";
import type { PageMenuItem } from "~/components/shell/page-menu";

// ─── Rename ──────────────────────────────────────────────────────────────────

interface RenameProps {
  name: string;
  /** Called with the new name; parent is responsible for committing it. */
  onRename?: (name: string) => void;
  /** Posts `{ intent, name }` to the route's action when set. */
  renameIntent?: string;
  /** Error from action data to show above the body. */
  renameError?: string;
}

function RenameRegistration({ name, onRename, renameIntent }: RenameProps) {
  const submit = useSubmit();
  return (
    <PageBarTitle
      title={name}
      onRename={(next) => {
        onRename?.(next);
        if (renameIntent) submit({ intent: renameIntent, name: next }, { method: "post" });
      }}
    />
  );
}

// ─── Restore affordance ──────────────────────────────────────────────────────

/** Drop-in "Restore this version" button for a version sidebar item.
 *  Calls onRestore which should seed the collab room from that version's body. */
export function RestoreVersionButton({
  onRestore,
  disabled,
}: {
  onRestore: () => void;
  disabled?: boolean;
}) {
  const dialog = useDialog();

  const handleClick = async () => {
    const ok = await dialog.confirm({
      title: "Restore this version?",
      description: "The working draft will be replaced with this version's content. This cannot be undone.",
      confirmLabel: "Restore",
      tone: "destructive",
    });
    if (ok) onRestore();
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={handleClick}
      title="Restore this version into the working draft"
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-os-accent-ink disabled:opacity-40"
    >
      <RotateCcw className="size-icon-sm" />
      Restore
    </button>
  );
}

// ─── Unsaved-changes guard ───────────────────────────────────────────────────

/**
 * Hook that fires a browser beforeunload warning when `isDirty` is true.
 * In collab mode the Y.Doc autosaves continuously; this guard targets the
 * explicit "Save Version" workflow — warn before navigating away while
 * `isCreating` is true (a version is in progress but not yet saved).
 */
export function useUnsavedGuard(isDirty: boolean) {
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);
}

// ─── Shell ───────────────────────────────────────────────────────────────────

export interface ManagedEditorShellProps {
  /** Document name displayed in the header. */
  name: string;
  /** Props forwarded to the inline rename sub-component. */
  rename?: RenameProps;
  /** Current save state (shown as a badge in the header). */
  saveState?: SaveState;
  /** Page-bar status after the title crumb, e.g. "v4 · In force". */
  status?: ReactNode;
  /** Page-bar buttons for the page itself, such as Preview. */
  headerActions?: ReactNode;
  /** The button that moves the work forward, beside the title. With a tab row it goes there instead. */
  primaryAction?: ReactNode;
  tabRow?: ReactNode;
  /** Another tab's content. The editor stays mounted behind it, so a draft survives. */
  panel?: ReactNode;
  /** Rows for the page's ⋯ menu. */
  menuItems?: PageMenuItem[];
  /** Full version sidebar — the caller owns version selection, listing, and restore. */
  versionSidebar?: ReactNode;
  /** Editor body + insert controls — rendered in the main column. */
  children: ReactNode;
  /** When true, the beforeunload guard fires to warn about unsaved version drafts. */
  isDrafting?: boolean;
}

export function ManagedEditorShell({
  name,
  rename,
  saveState,
  status,
  headerActions,
  primaryAction,
  tabRow,
  panel,
  menuItems,
  versionSidebar,
  children,
  isDrafting = false,
}: ManagedEditorShellProps) {
  // Wire the beforeunload guard so navigating away while drafting prompts.
  useUnsavedGuard(isDrafting);

  return (
    <div className="space-y-6">
      {(status || saveState) && (
        <PageBarPortal slot="status">
          <span className="flex min-w-0 items-center gap-2 text-sm text-os-muted">
            {status && <span className={cn("truncate", !isDrafting && "max-md:hidden")}>{status}</span>}
            {saveState && <SaveStatus state={saveState} />}
          </span>
        </PageBarPortal>
      )}
      {headerActions && <PageBarPortal slot="actions">{headerActions}</PageBarPortal>}
      {rename && <RenameRegistration {...rename} name={rename.name ?? name} />}
      {menuItems && <PageBarMenuItems items={menuItems} />}
      {rename?.renameError && <p className="text-sm text-destructive">{rename.renameError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{name}</PageTitle>
        {primaryAction}
      </div>
      {tabRow}
      {panel}

      <div hidden={!!panel} className="grid grid-cols-1 lg:grid-cols-[16rem_1fr] gap-6">
        {versionSidebar && (
          <aside className="space-y-2">{versionSidebar}</aside>
        )}
        <section className="space-y-6">{children}</section>
      </div>
    </div>
  );
}

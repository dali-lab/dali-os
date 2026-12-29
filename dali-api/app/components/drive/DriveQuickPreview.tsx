// DriveBrowser — the unified Drive's browser, in three views over one model.
//
// VIEWS: Miller columns (the default, Finder-style), list and grid. Search
//   results are a flat list. All of them share one interaction model: a plain
//   click selects, cmd/ctrl-click toggles, shift-click extends, a rubber-band
//   drag selects, a double-click opens (a folder is entered), and one keyboard
//   handler drives every view.
//
// Also here: type filter, search, drag-and-drop internal move, drag-to-upload,
//   favorites, rename, move, delete, bulk actions, context menu, breadcrumb, sort.

import { Spinner } from "~/components/ui/Spinner";
import { useEffect, useState } from "react";
import { X, FolderOpen } from "lucide-react";
import type { DriveItem } from "~/drive/lib/drive.server";
import { buttonClasses } from "~/components/ui/Button";
import { FilePreview } from "~/components/FilePreview";
import { Modal } from "~/components/Modal";
import { Z } from "~/components/ui/z";
import { isPreviewable } from "./browser-items";
import { itemIcon } from "./item-icons";
import { ItemDrawingTile, type DrawnItem } from "./ItemDrawing";
import { IconButton } from "~/components/ui/IconButton";

type Signed = { state: "loading" } | { state: "failed" } | { state: "ready"; url: string; contentType: string };

/** A short-lived inline link, asked for only when the preview opens. */
function useSignedPreview(item: DriveItem): Signed {
  const [signed, setSigned] = useState<Signed>({ state: "loading" });
  useEffect(() => {
    if (!isPreviewable(item)) {
      setSigned({ state: "failed" });
      return;
    }
    let live = true;
    setSigned({ state: "loading" });
    fetch(`/api/drive/preview?fileId=${encodeURIComponent(item.id)}`, { credentials: "include" })
      .then(async (res) => {
        const body = res.ok ? ((await res.json()) as { url: string; contentType: string }) : null;
        if (live) setSigned(body ? { state: "ready", url: body.url, contentType: body.contentType } : { state: "failed" });
      })
      .catch(() => live && setSigned({ state: "failed" }));
    return () => {
      live = false;
    };
  }, [item]);
  return signed;
}

function drawnItem(item: DriveItem): DrawnItem | null {
  const title = item.title || "";
  if (item.type === "file") return { kind: "file", title, contentType: item.contentType };
  if (item.type === "form") return { kind: "form", title };
  if (item.type !== "doc") return null;
  return { kind: item.isWhiteboard ? "whiteboard" : item.isSlides ? "slides" : "doc", title, notebook: item.isNotebook };
}

export function DriveQuickPreview({ item, onClose }: { item: DriveItem; onClose: () => void }) {
  const signed = useSignedPreview(item);
  const drawn = drawnItem(item);

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="drive-quick-preview-title"
      layer={Z.top}
      containerClassName="relative flex max-h-full w-full max-w-[960px] flex-col overflow-hidden os-surface outline-none"
    >
      <div data-testid="drive-quick-preview" className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <span className="flex min-w-0 items-center gap-2">
            {itemIcon(item)}
            <span id="drive-quick-preview-title" className="truncate font-medium text-foreground">{item.title || "Untitled"}</span>
          </span>
          <div className="flex items-center gap-2">
            {item.href && (
              <a
                href={item.href}
                className={buttonClasses("secondary")}
              >
                <FolderOpen className="size-icon-sm" /> Open
              </a>
            )}
            <IconButton label="Close preview" icon={X} onClick={onClose} />
          </div>
        </div>
        <div className="flex min-h-[50vh] flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
          {signed.state === "loading" ? (
            <span data-testid="drive-quick-preview-loading"><Spinner label="Loading the preview" size="lg" /></span>
          ) : signed.state === "ready" ? (
            <div className="flex w-full min-w-0 flex-col items-center">
              <FilePreview
                previewUrl={signed.url}
                downloadUrl={`/api/files/${item.id}/download`}
                contentType={signed.contentType}
                fileName={item.title || "Untitled"}
                canFullscreen={false}
              />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              {drawn ? <ItemDrawingTile item={drawn} /> : <span className="scale-[2.5]">{itemIcon(item)}</span>}
              {item.href && (
                <a
                  href={item.href}
                  className={buttonClasses("primary")}
                >
                  <FolderOpen className="size-icon-sm" /> Open
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ── Column view: droppable scope row (column 0) ──────────────────────────────

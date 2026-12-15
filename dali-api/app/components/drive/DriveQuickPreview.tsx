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

import { useEffect, useRef, useState } from "react";
import { X, FolderOpen } from "lucide-react";
import type { DriveItem } from "~/drive/lib/drive.server";
import { buttonClasses } from "~/components/ui/Button";
import { Z } from "~/components/ui/z";
import { isPreviewable, kindLabel } from "./browser-items";
import { itemIcon } from "./item-icons";

type Signed = { state: "loading" } | { state: "failed" } | { state: "ready"; url: string; kind: "image" | "pdf" };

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
        const body = res.ok ? ((await res.json()) as { url: string; kind: "image" | "pdf" }) : null;
        if (live) setSigned(body ? { state: "ready", url: body.url, kind: body.kind } : { state: "failed" });
      })
      .catch(() => live && setSigned({ state: "failed" }));
    return () => {
      live = false;
    };
  }, [item]);
  return signed;
}

export function DriveQuickPreview({ item, onClose }: { item: DriveItem; onClose: () => void }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cardRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);

  const signed = useSignedPreview(item);

  return (
    <div
      className={`fixed inset-0 ${Z.top} flex items-center justify-center bg-black/70 p-6`}
      data-testid="drive-quick-preview"
      onClick={onClose}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Preview of ${item.title || "Untitled"}`}
        tabIndex={-1}
        className="relative flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-card shadow-2xl outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <span className="flex min-w-0 items-center gap-2">
            {itemIcon(item)}
            <span className="truncate font-medium text-foreground">{item.title || "Untitled"}</span>
          </span>
          <div className="flex items-center gap-2">
            {item.href && (
              <a
                href={item.href}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-sm text-foreground hover:bg-muted/60"
              >
                <FolderOpen className="h-3.5 w-3.5" /> Open
              </a>
            )}
            <button
              type="button"
              aria-label="Close preview"
              onClick={onClose}
              className="rounded p-1 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="flex min-h-[50vh] flex-1 items-center justify-center overflow-auto bg-muted/30 p-4">
          {signed.state === "loading" ? (
            <p className="text-sm text-muted-foreground" data-testid="drive-quick-preview-loading">Loading preview</p>
          ) : signed.state === "ready" && signed.kind === "image" ? (
            <img src={signed.url} alt={item.title || "Preview"} className="max-h-[70vh] max-w-full object-contain" />
          ) : signed.state === "ready" ? (
            <iframe src={signed.url} title={item.title || "Preview"} className="h-[70vh] w-full rounded border border-border bg-card" />
          ) : (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <span className="scale-[2.5]">{itemIcon(item)}</span>
              <p className="text-sm text-muted-foreground">
                No inline preview for this {kindLabel(item).toLowerCase()}.
              </p>
              {item.href && (
                <a
                  href={item.href}
                  className={buttonClasses("primary", "sm")}
                >
                  <FolderOpen className="h-3.5 w-3.5" /> Open
                </a>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Column view: droppable scope row (column 0) ──────────────────────────────

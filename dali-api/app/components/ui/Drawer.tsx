import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { MODAL_TITLE_CLASS, Modal, useCloseGuard } from "~/components/Modal";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

// A right-edge sliding panel — a Modal variant, so Escape and focus trapping
// come for free. Extracted from TasksDrawer (AttentionPanel.tsx); the
// Recording rail's narrow-canvas states use this too
// (specs/archive/meeting-recording-rail.md).

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  /** As on Modal: `false` for a drawer that saves as you go. */
  isDirty?: boolean;
  /** Omit when `children` render their own header (e.g. RecordingRail,
   *  which already has a title + Close) — pass `labelledBy` instead so the
   *  dialog still has an accessible name; Drawer then renders no header
   *  of its own. */
  title?: ReactNode;
  /** Extra header controls before Close (e.g. "See all"). Ignored when
   *  `title` is omitted. */
  headerActions?: ReactNode;
  /** Required when `title` is omitted. */
  labelledBy?: string;
  children: ReactNode;
  /** Pinned below the scrollable body — action rows, not more content. */
  footer?: ReactNode;
  width?: 360 | 480;
  side?: "right" | "left";
}

function DrawerClose({ onClose }: { onClose: () => void }) {
  const guard = useCloseGuard();
  return <IconButton label="Close" icon={X} onClick={() => guard(onClose)} className="h-9 w-9" iconClassName="h-5 w-5 [stroke-width:1.5]" />;
}

export function Drawer({ open, onClose, isDirty, title, headerActions, labelledBy, children, footer, width = 480, side = "right" }: DrawerProps) {
  const generatedId = useId();
  const titleId = title !== undefined ? generatedId : labelledBy ?? generatedId;
  return (
    <Modal
      open={open}
      onClose={onClose}
      isDirty={isDirty}
      labelledBy={titleId}
      className={`fixed inset-0 ${Z.modal} flex ${side === "left" ? "justify-start" : "justify-end"} bg-os-overlay`}
      containerClassName={cn(
        "flex h-full w-full flex-col border-border bg-card outline-none",
        side === "left"
          ? "border-r shadow-[24px_0_60px_var(--color-os-shadow)] motion-safe:animate-detail-panel-left"
          : "border-l shadow-[-24px_0_60px_var(--color-os-shadow)] motion-safe:animate-detail-panel",
        width === 360 ? "max-w-[360px]" : "max-w-[480px]",
      )}
    >
      {title !== undefined && (
        <div data-modal-header className="flex items-center gap-2 px-6 pt-6 pb-4">
          <h2 id={titleId} className={cn("flex-1", MODAL_TITLE_CLASS)}>
            {title}
          </h2>
          {headerActions}
          <DrawerClose onClose={onClose} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {footer && <div className="shrink-0 px-5 py-3.5">{footer}</div>}
    </Modal>
  );
}

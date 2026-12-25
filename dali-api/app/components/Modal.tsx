import { buttonClasses } from "~/components/ui/Button";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "~/lib/cn";
import { modalCardClass } from "~/components/os-chrome";
import { Z } from "~/components/ui/z";
import { PageRowControlsBoundary } from "~/components/os-page";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

function getFocusable(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  return Array.from(nodes).filter(
    el => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true",
  );
}

/**
 * How many Modals are currently open, stored on the attribute itself (not a
 * module variable) so it survives fine across concurrently open Modals from
 * any instance of this module. theme.css hides BlockNote's side menu while
 * this is set — it positions by mouse Y against the whole viewport, so
 * hovering a transcript line inside a Modal that overlays the editor shows
 * the "+"/drag handle for whatever editor block happens to sit underneath.
 */
function bumpModalOpenCount(delta: 1 | -1) {
  const current = Number(document.body.getAttribute("data-modal-open") ?? "0");
  const next = Math.max(0, current + delta);
  if (next === 0) document.body.removeAttribute("data-modal-open");
  else document.body.setAttribute("data-modal-open", String(next));
}

/**
 * Pure helper for tab cycling at the boundaries of a focus trap.
 * Returns the element that should receive focus (caller calls .focus() and
 * preventDefault), or `null` to let the browser handle it normally.
 */
export function nextTrapTarget(
  focusable: HTMLElement[],
  current: Element | null,
  shiftKey: boolean,
): HTMLElement | null {
  if (focusable.length === 0) return null;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (shiftKey && current === first) return last;
  if (!shiftKey && current === last) return first;
  return null;
}

const openStack: symbol[] = [];

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  /** Element to focus when the modal opens. Defaults to first focusable. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /** Disable Escape-to-close (e.g. while a request is mid-flight). */
  disableEscape?: boolean;
  /** Replaces the whole overlay dress (Drawer). Most callers want placement and layer instead. */
  className?: string;
  /** Where the card sits: centered, or pinned near the top (command palette, tall forms). */
  placement?: "center" | "top";
  /** The stacking class for the overlay; defaults to Z.modal. */
  layer?: string;
  /** Overrides the dialog card entirely. Omit to take the shell's own. */
  containerClassName?: string;
}

export function Modal({
  open,
  onClose,
  labelledBy,
  children,
  initialFocusRef,
  disableEscape = false,
  className,
  placement = "center",
  layer = Z.modal,
  containerClassName,
}: ModalProps) {
  const overlayClass =
    className ??
    `fixed inset-0 ${layer} flex ${placement === "top" ? "items-start" : "items-center"} justify-center bg-os-overlay p-4 sm:p-6 overflow-y-auto`;
  const container = containerClassName ?? modalCardClass("small");
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open || !mounted) return;
    triggerRef.current = (document.activeElement as HTMLElement) ?? null;

    const dialog = dialogRef.current;
    if (dialog) {
      const target = initialFocusRef?.current ?? getFocusable(dialog)[0] ?? dialog;
      // preventScroll: focusing the dialog must not scroll the page/board
      // behind the overlay into view (the trigger — e.g. a task card — can be
      // far down a long board, which otherwise jumps it to the top on open).
      target.focus({ preventScroll: true });
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    bumpModalOpenCount(1);

    return () => {
      bumpModalOpenCount(-1);
      document.body.style.overflow = previousOverflow;
      const trigger = triggerRef.current;
      if (trigger && document.contains(trigger)) {
        trigger.focus();
      }
    };
  }, [open, mounted, initialFocusRef]);

  useEffect(() => {
    if (!open) return;
    const token = Symbol("modal");
    openStack.push(token);
    const onKeyDown = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (e.key === "Escape" && !disableEscape) {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = getFocusable(dialog);
      const next = nextTrapTarget(focusable, document.activeElement, e.shiftKey);
      if (next) {
        e.preventDefault();
        next.focus();
      } else if (focusable.length === 0) {
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      openStack.splice(openStack.indexOf(token), 1);
    };
  }, [open, onClose, disableEscape]);

  if (!open) return null;

  const overlay = (
    <div
      className={cn(overlayClass, "os-modal-overlay")}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onMouseDown={e => {
        if (e.target === e.currentTarget && !disableEscape) onClose();
      }}
    >
      <div ref={dialogRef} className={container} tabIndex={-1}>
        {children}
      </div>
    </div>
  );

  const isolated = <PageRowControlsBoundary>{overlay}</PageRowControlsBoundary>;
  return mounted ? createPortal(isolated, document.body) : isolated;
}

export const MODAL_TITLE_CLASS = "font-os text-lg font-bold leading-6 text-foreground";

export interface ModalHeaderProps {
  /** Must equal the `labelledBy` id passed to <Modal>. */
  titleId: string;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  /** Accessible name for the close button. */
  closeLabel?: string;
  /** Hide the standardized close button (rare; e.g. blocking flows). */
  hideClose?: boolean;
  /** Extra controls rendered immediately before the close button (e.g. Edit / Save). */
  actions?: ReactNode;
  className?: string;
}

export function ModalHeader({
  titleId,
  title,
  subtitle,
  onClose,
  closeLabel = "Close",
  hideClose = false,
  actions,
  className = "",
}: ModalHeaderProps) {
  return (
    <div className={cn("os-modal-header flex items-start justify-between gap-4", className)}>
      <div className="min-w-0">
        <h2
          id={titleId}
          className={MODAL_TITLE_CLASS}
        >
          {title}
        </h2>
        {subtitle && (
          <p className={cn("text-muted-foreground", "mt-1 text-sm")}>
            {subtitle}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {actions}
        {!hideClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="os-icon-btn"
          >
            <X className="size-icon-lg" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

export interface ModalFooterProps {
  onCancel: () => void;
  cancelLabel?: string;
  cancelDisabled?: boolean;
  /** Primary action button(s). Rendered right-most. */
  children: ReactNode;
  className?: string;
}

export function ModalFooter({
  onCancel,
  cancelLabel = "Cancel",
  cancelDisabled,
  children,
  className = "",
}: ModalFooterProps) {
  return (
    <div className={cn("os-modal-footer flex items-center justify-end gap-2 max-md:flex-wrap", className)}>
      <button
        type="button"
        onClick={onCancel}
        disabled={cancelDisabled}
        className={buttonClasses("ghost")}
      >
        {cancelLabel}
      </button>
      {children}
    </div>
  );
}

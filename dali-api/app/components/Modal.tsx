import { buttonClasses } from "~/components/ui/Button";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "~/lib/cn";
import { modalCardClass } from "~/components/os-chrome";
import { Z } from "~/components/ui/z";
import { isComposing } from "~/components/ui/composing";
import { lockPageScroll } from "~/lib/page-scroll-lock";
import { DialogContext, DISCARD_CHANGES } from "~/components/ui/dialog-context";
import { FLOATING_LAYER_SELECTOR, isInFloatingLayer } from "~/components/ui/floating/outside";
import { useTypedWork } from "~/components/ui/typed-work";
import { PageRowControlsBoundary } from "~/components/os-page";
import { IconButton } from "~/components/ui/IconButton";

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
    el =>
      !el.hasAttribute("disabled") &&
      el.getAttribute("aria-hidden") !== "true" &&
      !el.closest("[hidden]") &&
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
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

type OpenModal = { parent: OpenModal | null };
const openStack: OpenModal[] = [];
const OpenModalContext = createContext<OpenModal | null>(null);

const isWithin = (modal: OpenModal, ancestor: OpenModal): boolean =>
  !!modal.parent && (modal.parent === ancestor || isWithin(modal.parent, ancestor));

/** On top, unless a dialog inside it was already open: effects run for the inner one first. */
function pushOpen(modal: OpenModal) {
  const inner = openStack.findIndex((m) => isWithin(m, modal));
  openStack.splice(inner === -1 ? openStack.length : inner, 0, modal);
}

const HEADER_SELECTOR = "[data-modal-header], [aria-label='Close']";
const FIELD_SELECTOR = "input, textarea, select, [contenteditable='true']";

/** Where focus starts: the first control below the header, or the header's if there is nothing else. */
function firstTarget(dialog: HTMLElement): HTMLElement {
  const focusable = getFocusable(dialog);
  const target = focusable.find((el) => !el.closest(HEADER_SELECTOR)) ?? focusable[0] ?? dialog;
  const opensKeyboard = target.matches(FIELD_SELECTOR) && !!window.matchMedia?.("(hover: none)").matches;
  return opensKeyboard ? dialog : target;
}

/** The control to return to: a menu row is gone by then, so the button that opened its menu. */
function returnTarget(active: Element | null): HTMLElement | null {
  let el = active;
  for (let depth = 0; el && depth < 5; depth++) {
    const layer = el.closest("[role='menu'], [role='listbox']");
    if (!layer) break;
    el = [...document.querySelectorAll("[aria-controls]")].find((b) => layer.id && b.getAttribute("aria-controls") === layer.id) ?? null;
  }
  return el instanceof HTMLElement && el !== document.body ? el : null;
}

/** A picker, menu or calendar opened from the dialog takes Escape first. */
function hasLayerAbove(overlay: HTMLElement) {
  return [...document.querySelectorAll<HTMLElement>(FLOATING_LAYER_SELECTOR)].some(
    (layer) =>
      layer !== overlay &&
      !layer.contains(overlay) &&
      !layer.matches("[aria-modal='true']") &&
      layer.childElementCount > 0 &&
      !layer.querySelector(":scope > * > [role='tooltip'], :scope > [role='tooltip']") &&
      !!(overlay.contains(layer) || overlay.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
}

const DirtyContext = createContext<((dirty: boolean | undefined) => void) | null>(null);
/** For a form that knows it has edits: tells the dialog around it, which then asks before closing. */
export function useDialogDirty(dirty: boolean) {
  const report = useContext(DirtyContext);
  useEffect(() => {
    report?.(dirty);
    return () => report?.(undefined);
  }, [report, dirty]);
}

type CloseGuard = (close: () => void) => void;
const CloseGuardContext = createContext<CloseGuard>((close) => close());
/** For a dialog's own close buttons: `guard(onClose)` asks first when typed work would go. */
export const useCloseGuard = () => useContext(CloseGuardContext);

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  children: ReactNode;
  /** Element to focus when the modal opens. Defaults to first focusable. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /**
   * Whether closing would lose work, which asks first on Escape, the backdrop,
   * the X and Cancel. Left out, the dialog asks when someone typed in it. Pass
   * `false` when it saves as you type or its text is only a search.
   */
  isDirty?: boolean;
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
  isDirty,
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
  const parent = useContext(OpenModalContext);
  const selfRef = useRef<OpenModal>({ parent });
  selfRef.current.parent = parent;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const layerWasPressedAway = useRef(false);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") triggerRef.current = returnTarget(document.activeElement);
  wasOpen.current = open;

  const dialogs = useContext(DialogContext);
  const hasTyped = useTypedWork(dialogRef, open && mounted);
  const reported = useRef<boolean | undefined>(undefined);
  const report = useCallback((dirty: boolean | undefined) => {
    reported.current = dirty;
  }, []);
  const latest = useRef({ onClose, disableEscape, isDirty });
  latest.current = { onClose, disableEscape, isDirty };
  const asking = useRef(false);
  const question = useRef<AbortController | null>(null);
  const guard = useCallback<CloseGuard>(
    (close) => {
      if (asking.current) return;
      if (!dialogs || !(latest.current.isDirty ?? reported.current ?? hasTyped())) return close();
      asking.current = true;
      question.current = new AbortController();
      void dialogs.confirm({ ...DISCARD_CHANGES, signal: question.current.signal }).then((discard) => {
        asking.current = false;
        if (discard) close();
      });
    },
    [dialogs, hasTyped],
  );
  const guardRef = useRef(guard);
  guardRef.current = guard;
  const dismiss = useCallback(() => {
    if (!latest.current.disableEscape) guardRef.current(() => latest.current.onClose());
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    const overlay = overlayRef.current;
    if (!open || !mounted || !dialog || !overlay) return;
    const self = selfRef.current;
    pushOpen(self);
    const onTop = () => openStack[openStack.length - 1] === self;

    let order = getFocusable(dialog);
    let lastInside: HTMLElement = initialFocusRef?.current ?? firstTarget(dialog);
    if (dialog.contains(document.activeElement)) lastInside = document.activeElement as HTMLElement;
    // preventScroll: the page behind must not jump to the dialog.
    else lastInside.focus({ preventScroll: true });

    const inDialogBelow = (el: Element) => {
      const other = el.closest("[aria-modal='true']");
      return !!other && other !== overlay && !!(other.compareDocumentPosition(overlay) & Node.DOCUMENT_POSITION_FOLLOWING);
    };
    const isOutside = (el: Element | null) =>
      !el || (!dialog.contains(el) && (inDialogBelow(el) || (!isInFloatingLayer(el) && !el.closest("[data-toasts]"))));
    const resumeTarget = (focusable: HTMLElement[], back: boolean) => {
      const list = focusable.includes(lastInside) ? focusable : order;
      const at = list.indexOf(lastInside);
      const ahead = back ? list.slice(0, Math.max(at, 0)).reverse() : list.slice(at + 1);
      return ahead.find((el) => focusable.includes(el)) ?? focusable[back ? focusable.length - 1 : 0] ?? null;
    };
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (dialog.contains(target)) {
        lastInside = target;
        order = getFocusable(dialog);
        return;
      }
      if (!onTop() || !isOutside(target)) return;
      if (!(overlay.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_PRECEDING)) return;
      if (!triggerRef.current?.isConnected) triggerRef.current = target;
      (lastInside.isConnected ? lastInside : firstTarget(dialog)).focus({ preventScroll: true });
    };

    let layerWasOpen = false;
    const beforeKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") layerWasOpen = hasLayerAbove(overlay);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!onTop() || isComposing(e)) return;
      if (e.key === "Escape") {
        if (e.defaultPrevented || layerWasOpen || latest.current.disableEscape) return;
        e.stopPropagation();
        dismiss();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = getFocusable(dialog);
      const active = document.activeElement;
      const next = isOutside(active)
        ? resumeTarget(focusable, e.shiftKey)
        : nextTrapTarget(focusable, active, e.shiftKey);
      if (next) {
        e.preventDefault();
        next.focus();
      } else if (focusable.length === 0) {
        e.preventDefault();
      }
    };
    const beforePointerDown = () => {
      layerWasPressedAway.current = hasLayerAbove(overlay);
    };
    document.addEventListener("pointerdown", beforePointerDown, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("keydown", beforeKeyDown, true);
    document.addEventListener("keydown", onKeyDown);

    const unlockScroll = lockPageScroll();
    bumpModalOpenCount(1);

    return () => {
      document.removeEventListener("pointerdown", beforePointerDown, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("keydown", beforeKeyDown, true);
      document.removeEventListener("keydown", onKeyDown);
      openStack.splice(openStack.indexOf(self), 1);
      bumpModalOpenCount(-1);
      unlockScroll();
      question.current?.abort();
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
    };
  }, [open, mounted, initialFocusRef, dismiss]);

  if (!open) return null;

  const overlay = (
    <div
      ref={overlayRef}
      className={cn(overlayClass, "os-modal-overlay")}
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onMouseDown={e => {
        if (e.target === e.currentTarget && !layerWasPressedAway.current) dismiss();
      }}
    >
      <div ref={dialogRef} className={container} tabIndex={-1}>
        <OpenModalContext.Provider value={selfRef.current}>
          <CloseGuardContext.Provider value={guard}>
            <DirtyContext.Provider value={report}>{children}</DirtyContext.Provider>
          </CloseGuardContext.Provider>
        </OpenModalContext.Provider>
      </div>
    </div>
  );

  const isolated = <PageRowControlsBoundary>{overlay}</PageRowControlsBoundary>;
  return mounted ? createPortal(isolated, document.body) : isolated;
}

export const MODAL_TITLE_CLASS = "font-os text-lg font-bold leading-6 text-foreground";

/** The dialog's X, asking first when typed work would go. For a header of its own. */
export function ModalClose({ onClose, label = "Close" }: { onClose: () => void; label?: string }) {
  const guard = useCloseGuard();
  return <IconButton label={label} icon={X} size="md" onClick={() => guard(onClose)} />;
}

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
    <div data-modal-header className={cn("os-modal-header flex items-start justify-between gap-4", className)}>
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
          <ModalClose onClose={onClose} label={closeLabel} />
        )}
      </div>
    </div>
  );
}

/** Closes the dialog around it, asking first when typed work would go. For a dialog without `ModalFooter`. */
export function ModalCancel({ onCancel, children = "Cancel", disabled, className }: { onCancel: () => void; children?: ReactNode; disabled?: boolean; className?: string }) {
  const guard = useCloseGuard();
  return (
    <button type="button" onClick={() => guard(onCancel)} disabled={disabled} className={buttonClasses("ghost", "md", className)}>
      {children}
    </button>
  );
}

export interface ModalFooterProps {
  onCancel: () => void;
  /** Cancel only goes back a step, so nothing typed is lost. */
  keepsWork?: boolean;
  cancelLabel?: string;
  cancelDisabled?: boolean;
  /** Primary action button(s). Rendered right-most. */
  children: ReactNode;
  className?: string;
}

export function ModalFooter({
  onCancel,
  keepsWork = false,
  cancelLabel = "Cancel",
  cancelDisabled,
  children,
  className = "",
}: ModalFooterProps) {
  return (
    <div className={cn("os-modal-footer flex items-center justify-end gap-2 max-md:flex-wrap", className)}>
      {keepsWork ? (
        <button type="button" onClick={onCancel} disabled={cancelDisabled} className={buttonClasses("ghost")}>
          {cancelLabel}
        </button>
      ) : (
        <ModalCancel onCancel={onCancel} disabled={cancelDisabled}>
          {cancelLabel}
        </ModalCancel>
      )}
      {children}
    </div>
  );
}

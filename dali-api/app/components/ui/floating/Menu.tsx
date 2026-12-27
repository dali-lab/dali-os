import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { Check, ChevronRight } from "lucide-react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useListItem,
  useListNavigation,
  useMergeRefs,
  useRole,
  useTypeahead,
  FloatingFocusManager,
  FloatingList,
  FloatingPortal,
} from "@floating-ui/react";
import { OS_MENU_ITEM_CLASS } from "./styles";
import { usePanelClass } from "./os-styles";

// Action menu (the ⋯ / profile / breadcrumb menus, split-button popups). Items
// are callbacks or links. Shared with ContextMenu.tsx via MenuContext so both
// reuse the same Item components and keyboard/ARIA wiring.

/** A plain letter, not a shortcut: it looks for a row, and must not reach the page's own shortcuts. */
const isTyping = (e: KeyboardEvent) => e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey;

const isTextField = (target: EventTarget) => target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea"));

/** Keys an open menu keeps to itself. Tab closes it, back to its button. */
export function menuKeyDown(close: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === "Tab") {
      e.preventDefault();
      close();
    } else if (isTyping(e)) {
      e.stopPropagation();
    }
  };
}

type MenuContextValue = {
  activeIndex: number | null;
  getItemProps: (userProps?: Record<string, unknown>) => Record<string, unknown>;
  close: () => void;
  pinned?: boolean;
};

export const MenuContext = createContext<MenuContextValue | null>(null);

function useMenuContext(who: string) {
  const ctx = useContext(MenuContext);
  if (!ctx) throw new Error(`${who} must be rendered inside <Menu> or <ContextMenu>`);
  return ctx;
}

function MenuRoot({
  trigger,
  children,
  align = "left",
  side = "bottom",
  matchWidth = false,
  tall = false,
  pinned = false,
  ariaLabel,
}: {
  /**
   * A single focusable element (usually a <button>) that opens the menu, or a
   * function of the open state (for e.g. rotating a chevron while open).
   */
  trigger: ReactElement | ((open: boolean) => ReactElement);
  children: ReactNode;
  align?: "left" | "right";
  /** Where it opens first; it flips when there is no room. */
  side?: "bottom" | "top";
  /** At least as wide as the trigger. */
  matchWidth?: boolean;
  /** Room for a page's whole menu before it scrolls. */
  tall?: boolean;
  /** For a trigger in a fixed or sticky bar: the panel holds still while the page scrolls. */
  pinned?: boolean;
  ariaLabel?: string;
}) {
  const panelClass = usePanelClass();
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const listRef = useRef<Array<HTMLElement | null>>([]);
  const labelsRef = useRef<Array<string | null>>([]);

  const { refs, floatingStyles, context } = useFloating({
    open,
    onOpenChange: (o) => {
      setOpen(o);
      if (!o) setActiveIndex(null);
    },
    strategy: pinned ? "fixed" : "absolute",
    placement: `${side}-${align === "right" ? "end" : "start"}`,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ elements, rects, availableHeight }) {
          Object.assign(elements.floating.style, {
            minWidth: matchWidth ? `${rects.reference.width}px` : "",
            maxHeight: `${Math.min(availableHeight, tall ? 560 : 360)}px`,
          });
        },
      }),
    ],
  });

  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePress: outsidePressExceptSubmenus });
  const role = useRole(context, { role: "menu" });
  const listNav = useListNavigation(context, {
    listRef,
    activeIndex,
    onNavigate: setActiveIndex,
    loop: true,
  });
  const typeahead = useTypeahead(context, { listRef: labelsRef, activeIndex, onMatch: open ? setActiveIndex : undefined });
  const { getReferenceProps, getFloatingProps, getItemProps } = useInteractions([
    click,
    dismiss,
    role,
    listNav,
    typeahead,
  ]);

  useEffect(() => {
    if (!open) return;
    const top = () => {
      if (refs.floating.current) refs.floating.current.scrollTop = 0;
    };
    top();
    const raf = requestAnimationFrame(top);
    return () => cancelAnimationFrame(raf);
  }, [open, refs.floating]);

  const close = useCallback(() => setOpen(false), []);
  const menuValue = useMemo<MenuContextValue>(
    () => ({ activeIndex, getItemProps, close, pinned }),
    [activeIndex, getItemProps, close, pinned],
  );

  const triggerNode = typeof trigger === "function" ? trigger(open) : trigger;
  const childRef =
    (triggerNode as { ref?: unknown }).ref ?? (triggerNode.props as { ref?: unknown }).ref;
  const triggerRef = useMergeRefs([refs.setReference, childRef as never]);
  const triggerEl = isValidElement(triggerNode)
    ? cloneElement(triggerNode, {
        ref: triggerRef,
        ...getReferenceProps(triggerNode.props as Record<string, unknown>),
      } as Record<string, unknown>)
    : triggerNode;

  return (
    <>
      {triggerEl}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false} closeOnFocusOut={false}>
            <div
              ref={refs.setFloating}
              style={floatingStyles}
              aria-label={ariaLabel}
              className={`${panelClass} min-w-[10rem]`}
              {...getFloatingProps({ onKeyDown: menuKeyDown(close) })}
            >
              <MenuContext.Provider value={menuValue}>
                <FloatingList elementsRef={listRef} labelsRef={labelsRef}>
                  {children}
                </FloatingList>
              </MenuContext.Provider>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}

const ICON_CLASS = "flex size-icon shrink-0 items-center justify-center [&>svg]:size-icon";

function itemClass(active: boolean, destructive?: boolean, override?: string) {
  if (override) return override;
  if (destructive)
    return `${OS_MENU_ITEM_CLASS} os-menu-danger text-destructive ${active ? "bg-destructive/10" : "hover:bg-destructive/10"}`;
  return `${OS_MENU_ITEM_CLASS} text-foreground ${active ? "bg-muted" : "hover:bg-muted"}`;
}

export function MenuItem({
  children,
  label,
  icon,
  shortcut,
  checked,
  onSelect,
  disabled,
  destructive,
  className,
  selected,
  itemProps,
  keepOpen,
}: {
  children: ReactNode;
  /** Type-ahead text; defaults to `children` when it's a string. */
  label?: string;
  icon?: ReactNode;
  /** A muted hint at the row's trailing edge, e.g. the key that does the same thing. */
  shortcut?: string;
  /** Marks the row as the current choice: a check takes the icon's place. */
  checked?: boolean;
  onSelect?: () => void;
  disabled?: boolean;
  destructive?: boolean;
  className?: string;
  /** One of a set, such as the open section: the picked row keeps its icon and gets a check at the end. */
  selected?: boolean;
  /** Handlers a caller needs on the row itself, such as opening in a new window tab. */
  itemProps?: ButtonHTMLAttributes<HTMLButtonElement>;
  /** Leaves the menu open after a click. */
  keepOpen?: boolean;
}) {
  const menu = useMenuContext("<Menu.Item>");
  const item = useListItem({ label: disabled ? null : label ?? (typeof children === "string" ? children : undefined) });
  const active = menu.activeIndex === item.index;
  return (
    <button
      type="button"
      role={selected !== undefined ? "menuitemradio" : checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={selected ?? checked}
      ref={item.ref}
      disabled={disabled}
      tabIndex={active ? 0 : -1}
      className={itemClass(active, destructive, className)}
      {...menu.getItemProps({
        ...itemProps,
        onClick: (e: MouseEvent<HTMLButtonElement>) => {
          if (disabled) return;
          itemProps?.onClick?.(e);
          onSelect?.();
          if (!keepOpen) menu.close();
        },
      })}
    >
      {checked ? (
        <Check className="size-icon shrink-0 text-muted-foreground" aria-hidden />
      ) : (
        (icon || checked === false) && (
          <span className={`${ICON_CLASS} ${destructive ? "text-destructive" : "text-muted-foreground"}`}>{icon}</span>
        )
      )}
      {shortcut ? <span className="min-w-0 flex-1">{children}</span> : children}
      {shortcut && <span className="ml-4 shrink-0 text-xs text-muted-foreground touch:hidden">{shortcut}</span>}
      {selected && <Check className="ml-auto size-icon shrink-0 text-os-accent-ink" aria-hidden />}
    </button>
  );
}

export function MenuLinkItem({
  children,
  to,
  label,
  icon,
  muted,
  className,
  onSelect,
}: {
  children: ReactNode;
  to: string;
  label?: string;
  icon?: ReactNode;
  muted?: boolean;
  className?: string;
  onSelect?: () => void;
}) {
  const menu = useMenuContext("<Menu.LinkItem>");
  const item = useListItem({ label: label ?? (typeof children === "string" ? children : undefined) });
  const active = menu.activeIndex === item.index;
  return (
    <Link
      to={to}
      role="menuitem"
      ref={item.ref}
      tabIndex={active ? 0 : -1}
      className={
        className ??
        `${OS_MENU_ITEM_CLASS} ${muted ? "text-muted-foreground" : "text-foreground"} ${active ? "bg-muted" : "hover:bg-muted"}`
      }
      {...menu.getItemProps({
        onClick: () => {
          onSelect?.();
          menu.close();
        },
      })}
    >
      {icon && <span className={`${ICON_CLASS} text-muted-foreground`}>{icon}</span>}
      {children}
    </Link>
  );
}

const SUB_SELECTOR = "[data-menu-sub]";

/** Keeps a click inside a submenu panel from counting as a click outside the menu that holds it. */
export const outsidePressExceptSubmenus = (event: Event) => !(event.target as Element | null)?.closest?.(SUB_SELECTOR);

/** A row that opens a second panel beside it on hover, click or the right arrow key. */
export function MenuSub({
  label,
  icon,
  disabled,
  children,
}: {
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  children: ReactNode;
}) {
  const menu = useMenuContext("<Menu.Sub>");
  const panelClass = usePanelClass();
  const item = useListItem({ label: disabled ? null : label });
  const active = menu.activeIndex === item.index;
  const [open, setOpen] = useState(false);
  const listRef = useRef<Array<HTMLElement | null>>([]);
  const labelsRef = useRef<Array<string | null>>([]);
  const hovered = useRef(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const { refs, floatingStyles } = useFloating({
    open,
    onOpenChange: setOpen,
    strategy: menu.pinned ? "fixed" : "absolute",
    placement: "right-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset({ mainAxis: 2, alignmentAxis: -6 }),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ elements, availableHeight }) {
          Object.assign(elements.floating.style, { maxHeight: `${Math.min(availableHeight, 360)}px` });
        },
      }),
    ],
  });
  const subMenu = useMemo<MenuContextValue>(
    () => ({ activeIndex: null, getItemProps: (props) => props ?? {}, close: menu.close, pinned: menu.pinned }),
    [menu.close, menu.pinned],
  );
  const setTrigger = useMergeRefs([item.ref, refs.setReference, triggerRef]);
  const panelId = useId();
  const rows = () => [...(panelRef.current?.querySelectorAll<HTMLElement>("[role^='menuitem']:not(:disabled)") ?? [])];
  const focusRow = (dir: 1 | -1 | "first" | "last") => {
    const all = rows();
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    const next = dir === "first" ? 0 : dir === "last" ? all.length - 1 : (at + dir + all.length) % all.length;
    all[next].focus();
  };
  const focusMatch = (letter: string) => {
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    [...all.slice(at + 1), ...all.slice(0, at + 1)]
      .find((row) => row.textContent?.trim().toLowerCase().startsWith(letter.toLowerCase()))
      ?.focus();
  };
  return (
    <div 
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        hovered.current = false;
        setOpen(false);
      }}
    >
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        ref={setTrigger}
        disabled={disabled}
        tabIndex={active ? 0 : -1}
        className={itemClass(active || open, false)}
        {...menu.getItemProps({
          onClick: () => setOpen((o) => hovered.current || !o),
          onPointerEnter: (e: React.PointerEvent) => {
            if (e.pointerType !== "mouse" || disabled) return;
            hovered.current = true;
            setOpen(true);
          },
          onKeyDown: (e: React.KeyboardEvent) => {
            if (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.stopPropagation();
              setOpen(true);
              setTimeout(() => focusRow("first"), 0);
            }
          },
        })}
      >
        {icon && <span className={`${ICON_CLASS} text-muted-foreground`}>{icon}</span>}
        <span className="min-w-0 flex-1">{label}</span>
        <ChevronRight className="ml-4 size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && (
        <FloatingPortal>
          <div
            ref={(node) => {
              refs.setFloating(node);
              panelRef.current = node;
            }}
            data-menu-sub
            id={panelId}
            role="menu"
            aria-label={label}
            style={floatingStyles}
            className={`${panelClass} min-w-[10rem]`}
            onMouseDown={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                e.stopPropagation();
                focusRow(e.key === "ArrowDown" ? 1 : -1);
              } else if (isTextField(e.target) && (e.key === "Home" || e.key === "End" || isTyping(e))) {
                e.stopPropagation();
              } else if (e.key === "Home" || e.key === "End") {
                e.preventDefault();
                e.stopPropagation();
                focusRow(e.key === "Home" ? "first" : "last");
              } else if (isTyping(e) && e.key !== " ") {
                e.stopPropagation();
                focusMatch(e.key);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                triggerRef.current?.focus();
              }
            }}
          >
            <MenuContext.Provider value={subMenu}>
              <FloatingList elementsRef={listRef} labelsRef={labelsRef}>
                {children}
              </FloatingList>
            </MenuContext.Provider>
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}

export function MenuSeparator() {
  return <hr className="my-1 border-border" />;
}

export const Menu = Object.assign(MenuRoot, {
  Item: MenuItem,
  LinkItem: MenuLinkItem,
  Separator: MenuSeparator,
  Sub: MenuSub,
});

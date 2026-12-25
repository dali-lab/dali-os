import {
  cloneElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useListNavigation,
  useRole,
  useTypeahead,
  FloatingFocusManager,
  FloatingList,
  FloatingPortal,
} from "@floating-ui/react";
import { MenuContext, menuKeyDown, outsidePressExceptSubmenus } from "./Menu";
import { usePanelClass } from "./os-styles";

export const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 8;
const TOUCH_CLASS = "touch:select-none touch:[-webkit-touch-callout:none]";

type Handler<E> = ((e: E) => void) | undefined;

export function ContextMenu({
  children,
  items,
  ariaLabel,
}: {
  /** The right-clickable target (a single element). */
  children: ReactElement;
  /** Menu body — <Menu.Item> / <Menu.Separator> nodes. */
  items: ReactNode;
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
    placement: "bottom-start",
    whileElementsMounted: autoUpdate,
    middleware: [
      offset({ mainAxis: 2 }),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ elements, availableHeight }) {
          Object.assign(elements.floating.style, {
            maxHeight: `${Math.min(availableHeight, 360)}px`,
          });
        },
      }),
    ],
  });

  const dismiss = useDismiss(context, { outsidePress: outsidePressExceptSubmenus });
  const role = useRole(context, { role: "menu" });
  const listNav = useListNavigation(context, {
    listRef,
    activeIndex,
    onNavigate: setActiveIndex,
    loop: true,
  });
  const typeahead = useTypeahead(context, { listRef: labelsRef, activeIndex, onMatch: setActiveIndex });
  const { getFloatingProps, getItemProps } = useInteractions([dismiss, role, listNav, typeahead]);

  const close = useCallback(() => setOpen(false), []);
  const menuValue = useMemo(
    () => ({ activeIndex, getItemProps, close }),
    [activeIndex, getItemProps, close],
  );

  const openAtPoint = useCallback(
    (x: number, y: number) => {
      refs.setPositionReference({
        getBoundingClientRect() {
          return { width: 0, height: 0, x, y, top: y, left: x, right: x, bottom: y };
        },
      });
      setOpen(true);
    },
    [refs],
  );

  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const swallowClick = useRef(false);
  const cancelPress = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => cancelPress, [cancelPress]);

  const props = children.props as {
    className?: unknown;
    onContextMenu?: Handler<ReactMouseEvent>;
    onPointerDown?: Handler<ReactPointerEvent>;
    onPointerMove?: Handler<ReactPointerEvent>;
    onPointerUp?: Handler<ReactPointerEvent>;
    onPointerCancel?: Handler<ReactPointerEvent>;
    onClickCapture?: Handler<ReactMouseEvent>;
  };

  const child = cloneElement(children, {
    ...(typeof props.className === "string" || props.className === undefined
      ? { className: props.className ? `${props.className} ${TOUCH_CLASS}` : TOUCH_CLASS }
      : {}),
    onContextMenu: (e: ReactMouseEvent) => {
      props.onContextMenu?.(e);
      e.preventDefault();
      if (press.current) swallowClick.current = true;
      cancelPress();
      openAtPoint(e.clientX, e.clientY);
    },
    onPointerDown: (e: ReactPointerEvent) => {
      props.onPointerDown?.(e);
      swallowClick.current = false;
      cancelPress();
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      if ((e.target as Element).closest?.("input,textarea,select,[contenteditable=''],[contenteditable='true']")) return;
      const { clientX: x, clientY: y } = e;
      press.current = {
        x,
        y,
        timer: setTimeout(() => {
          press.current = null;
          swallowClick.current = true;
          openAtPoint(x, y);
        }, LONG_PRESS_MS),
      };
    },
    onPointerMove: (e: ReactPointerEvent) => {
      props.onPointerMove?.(e);
      const p = press.current;
      if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > LONG_PRESS_SLOP) cancelPress();
    },
    onPointerUp: (e: ReactPointerEvent) => {
      props.onPointerUp?.(e);
      cancelPress();
    },
    onPointerCancel: (e: ReactPointerEvent) => {
      props.onPointerCancel?.(e);
      cancelPress();
    },
    onClickCapture: (e: ReactMouseEvent) => {
      if (swallowClick.current) {
        swallowClick.current = false;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      props.onClickCapture?.(e);
    },
  } as Record<string, unknown>);

  return (
    <>
      {child}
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
                  {items}
                </FloatingList>
              </MenuContext.Provider>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}

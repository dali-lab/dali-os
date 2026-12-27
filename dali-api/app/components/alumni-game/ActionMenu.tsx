import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ART } from "./assets";
import { actionLabel, actionsFor, type SocialAction, type SocialTarget } from "./social";

function iconFor(a: SocialAction): string | undefined {
  if (a.key === "gesture") return ART[`emote-${a.gesture}.png`];
  return ART[`action-${a.key}.png`];
}

// How far to slide the ring so all of its options stay inside the window.
export function fitShift(
  box: { left: number; top: number; right: number; bottom: number },
  view: { width: number; height: number },
  margin = 8,
): { dx: number; dy: number } {
  const axis = (lo: number, hi: number, size: number) => {
    if (hi - lo > size - margin * 2) return Math.round((size - (hi + lo)) / 2);
    if (lo < margin) return margin - lo;
    if (hi > size - margin) return size - margin - hi;
    return 0;
  };
  return { dx: axis(box.left, box.right, view.width), dy: axis(box.top, box.bottom, view.height) };
}

// Px between the middle of the person and the list.
export const LIST_GAP = 64;

// The list sits to the right of the person unless it would run off the window.
export function listSide(x: number, width: number, viewWidth: number, margin = 8): "right" | "left" {
  return x + LIST_GAP + width <= viewWidth - margin || x - LIST_GAP - width < margin ? "right" : "left";
}

export function ActionMenu({
  target,
  at,
  onPick,
  onClose,
}: {
  target: SocialTarget;
  at: { x: number; y: number };
  onPick: (action: SocialAction) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const actions = actionsFor(target);
  const [place, setPlace] = useState<{ side: "right" | "left"; dy: number }>({ side: "right", dy: 0 });

  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || list.offsetWidth === 0) return;
    const k = parseFloat(getComputedStyle(list).getPropertyValue("--ag-hud")) || 1;
    const w = list.offsetWidth * k;
    const h = list.offsetHeight * k;
    const root = document.documentElement;
    const side = listSide(at.x, w, root.clientWidth);
    const { dy } = fitShift({ left: 0, top: at.y - h / 2, right: 1, bottom: at.y + h / 2 }, { width: 1, height: root.clientHeight });
    setPlace({ side, dy });
  }, [at.x, at.y]);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const onArrows = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(i + step + items.length) % items.length]?.focus();
  };

  return (
    <div className="ag-pie" style={{ left: at.x, top: at.y + place.dy }}>
      <div
        ref={ref}
        className="ag-pie-list"
        data-side={place.side}
        role="menu"
        aria-label={target.kind === "self" ? "Things to do" : `Things to do with ${target.name}`}
        onKeyDown={onArrows}
      >
        {actions.map((a, i) => {
          const icon = iconFor(a);
          return (
            <button
              key={a.key === "gesture" ? a.gesture : a.key}
              type="button"
              role="menuitem"
              className="ag-pie-item"
              style={{ animationDelay: `${i * 25}ms` }}
              data-sfx="select"
              onClick={() => onPick(a)}
            >
              {icon ? <img src={icon} alt="" /> : null}
              {actionLabel(a, target)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

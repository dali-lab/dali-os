import type { Activators, SensorInstance, SensorProps } from "@dnd-kit/core";
import { LONG_PRESS_MS } from "~/components/ui/floating/ContextMenu";

export const HOLD_TO_ARM_MS = 200;
export const DRAG_SLOP_PX = 8;

type Coordinates = { x: number; y: number };

function point(e: TouchEvent): Coordinates | null {
  const t = e.touches[0] ?? e.changedTouches?.[0];
  return t ? { x: t.clientX, y: t.clientY } : null;
}

/**
 * A touch drag that starts when the finger holds still briefly and then moves.
 * Moving sooner scrolls; holding still until the long-press opens the item menu.
 */
export class HoldThenMoveTouchSensor implements SensorInstance {
  autoScrollEnabled = true;
  private armed = false;
  private started = false;
  private readonly origin: Coordinates | null;
  private readonly target: EventTarget;
  private readonly timers: ReturnType<typeof setTimeout>[];

  constructor(private readonly props: SensorProps<object>) {
    const event = props.event as TouchEvent;
    this.origin = point(event);
    this.target = event.target ?? window;
    this.onMove = this.onMove.bind(this);
    this.onEnd = this.onEnd.bind(this);
    this.cancel = this.cancel.bind(this);
    this.target.addEventListener("touchmove", this.onMove as EventListener, { passive: false });
    this.target.addEventListener("touchend", this.onEnd);
    this.target.addEventListener("touchcancel", this.cancel);
    this.timers = [
      setTimeout(() => (this.armed = true), HOLD_TO_ARM_MS),
      setTimeout(() => {
        if (!this.started) this.cancel();
      }, LONG_PRESS_MS),
    ];
  }

  static activators: Activators<object> = [
    {
      eventName: "onTouchStart",
      handler: ({ nativeEvent }: { nativeEvent: TouchEvent }) => nativeEvent.touches.length <= 1,
    },
  ];

  static setup() {
    const noop = () => {};
    window.addEventListener("touchmove", noop, { capture: false, passive: false });
    return () => window.removeEventListener("touchmove", noop);
  }

  private onMove(e: TouchEvent) {
    const at = point(e);
    if (!at || !this.origin) return;
    if (!this.started) {
      if (Math.hypot(at.x - this.origin.x, at.y - this.origin.y) <= DRAG_SLOP_PX) return;
      if (!this.armed) return this.cancel();
      if (e.cancelable) e.preventDefault();
      this.started = true;
      this.timers.forEach(clearTimeout);
      this.props.onStart(this.origin);
    }
    if (e.cancelable) e.preventDefault();
    this.props.onMove(at);
  }

  private detach() {
    this.timers.forEach(clearTimeout);
    this.target.removeEventListener("touchmove", this.onMove as EventListener);
    this.target.removeEventListener("touchend", this.onEnd);
    this.target.removeEventListener("touchcancel", this.cancel);
  }

  private onEnd() {
    this.detach();
    if (!this.started) this.props.onAbort(this.props.active);
    this.props.onEnd();
  }

  private cancel() {
    this.detach();
    if (!this.started) this.props.onAbort(this.props.active);
    this.props.onCancel();
  }
}

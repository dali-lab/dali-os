import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation, useNavigate, useNavigation } from "react-router";
import { withNext } from "~/lib/login-next";
import { Z } from "~/components/ui/z";
import { prefersReducedMotion } from "~/lib/reduced-motion";
import {
  FADE_MS,
  PIXEL_HOLD_AT,
  PIXEL_NAVIGATE_AT,
  PIXEL_TOTAL_MS,
  pixelFrame,
  type PixelMode,
  type Point,
} from "~/components/pixel-transition/plan";

export type PixelRequest = { kind: PixelMode; to: string; origin?: Point | null };

export const PIXEL_EVENT = "dali:pixel-transition";
const READY_CAP_MS = 4000;

export function originOf(el: Element | null | undefined): Point | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** True when the host took the request and will navigate. */
export function requestPixelTransition(req: PixelRequest): boolean {
  if (typeof window === "undefined") return false;
  const event = new CustomEvent<PixelRequest>(PIXEL_EVENT, { detail: req, cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

export function usePixelNavigate() {
  const navigate = useNavigate();
  return (kind: PixelMode, to: string, from?: Element | null) => {
    if (!requestPixelTransition({ kind, to, origin: originOf(from) })) void navigate(to);
  };
}

export const PIXEL_LAB_HREF = "/alumni/lab";

type ClickProps = { onClick?: (e: MouseEvent<HTMLElement>) => void } & Record<string, unknown>;

export function pixelEnterProps<T extends ClickProps>(props: T, href: string): T {
  if (href !== PIXEL_LAB_HREF) return props;
  return {
    ...props,
    onClick: (e: MouseEvent<HTMLElement>) => {
      const plain = e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
      const { pathname, search } = window.location;
      const to = withNext(href, pathname + search);
      if (plain && pathname !== href && requestPixelTransition({ kind: "enter", to, origin: originOf(e.currentTarget) })) return;
      props.onClick?.(e);
    },
  };
}

type Active = { req: PixelRequest; reduced: boolean };

export function PixelTransitionHost() {
  const navigate = useNavigate();
  const navigation = useNavigation();
  const location = useLocation();
  const [active, setActive] = useState<Active | null>(null);
  const activeRef = useRef<Active | null>(null);
  const startKey = useRef<string | null>(null);
  const navigated = useRef(false);
  const settled = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fadeIn, setFadeIn] = useState(false);

  settled.current = navigated.current && navigation.state === "idle" && location.key !== startKey.current;

  useEffect(() => {
    const onRequest = (e: Event) => {
      if (activeRef.current) return;
      const req = (e as CustomEvent<PixelRequest>).detail;
      e.preventDefault();
      navigated.current = false;
      startKey.current = location.key;
      const next = { req, reduced: prefersReducedMotion() };
      activeRef.current = next;
      setFadeIn(false);
      setActive(next);
    };
    window.addEventListener(PIXEL_EVENT, onRequest);
    return () => window.removeEventListener(PIXEL_EVENT, onRequest);
  }, [location.key]);

  useEffect(() => {
    if (!active) return;
    const finish = () => {
      activeRef.current = null;
      setActive(null);
    };
    const go = () => {
      navigated.current = true;
      void navigate(active.req.to);
    };

    if (active.reduced) {
      const timers = [
        setTimeout(() => setFadeIn(true), 0),
        setTimeout(go, FADE_MS / 2),
        setTimeout(() => setFadeIn(false), FADE_MS / 2 + 20),
        setTimeout(finish, FADE_MS + 40),
      ];
      return () => timers.forEach(clearTimeout);
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      go();
      finish();
      return;
    }
    const width = (canvas.width = window.innerWidth);
    const height = (canvas.height = window.innerHeight);
    const origin = active.req.origin ?? { x: width / 2, y: height / 2 };
    const { kind } = active.req;
    let clock = 0;
    let last = performance.now();
    let waited = 0;
    let frame = 0;
    let stopped = false;

    const tick = (now: number) => {
      if (stopped) return;
      const dt = Math.min(now - last, 50);
      last = now;
      const holding = clock >= PIXEL_HOLD_AT[kind] && !settled.current && waited < READY_CAP_MS;
      if (holding) waited += dt;
      else clock += dt;
      if (clock >= PIXEL_NAVIGATE_AT[kind] && !navigated.current) go();
      if (clock >= PIXEL_TOTAL_MS) {
        finish();
        return;
      }
      ctx.clearRect(0, 0, width, height);
      for (const c of pixelFrame(kind, Math.min(clock, PIXEL_TOTAL_MS), width, height, origin)) {
        const shimmer = holding ? 0.82 + 0.18 * Math.sin(waited / 90 + c.x * 0.01 + c.y * 0.013) : 1;
        ctx.globalAlpha = c.alpha * shimmer;
        ctx.fillStyle = c.color;
        const w = c.w * c.scaleX;
        ctx.fillRect(c.x + (c.w - w) / 2, c.y, w + 1, c.h + 1);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
    // The request is fixed for the life of one transition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  if (!active) return null;
  return active.reduced ? (
    <div
      aria-hidden
      data-pixel-transition="fade"
      className={`pointer-events-auto fixed inset-0 ${Z.top} bg-background transition-opacity`}
      style={{ opacity: fadeIn ? 1 : 0, transitionDuration: `${FADE_MS / 2}ms` }}
    />
  ) : (
    <canvas ref={canvasRef} aria-hidden data-pixel-transition={active.req.kind} className={`pointer-events-auto fixed inset-0 ${Z.top}`} />
  );
}

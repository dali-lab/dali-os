import { useEffect, useRef } from "react";
import type { AvatarConfig } from "~/components/alumni-game/pixel-avatar";

const VIEW = { width: 64, height: 75 };
const SCALE = 2;

export function PixelCharacter({ config, name }: { config: AvatarConfig; name: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const look = JSON.stringify(config);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    // Loaded on demand so profiles without a character skip the game's art list.
    Promise.all([import("~/components/alumni-game/pixel-avatar"), import("~/components/alumni-game/assets")])
      .then(async ([{ buildIdleFrames, FRAME_VIEW, IDLE_FRAME_MS, idleFrameIndex }, { AVATAR_ASSETS }]) => {
        const frames = await buildIdleFrames(JSON.parse(look) as AvatarConfig, AVATAR_ASSETS);
        const ctx = ref.current?.getContext("2d");
        if (cancelled || !ctx) return;
        const { x, y, w, h } = FRAME_VIEW;
        const paint = (frame: HTMLCanvasElement) => {
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(frame, x, y, w, h, 0, 0, w, h);
        };
        paint(frames[0]);
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        timer = setInterval(() => paint(frames[idleFrameIndex(performance.now())]), IDLE_FRAME_MS);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [look]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={`${name}'s pixel character`}
      width={VIEW.width}
      height={VIEW.height}
      className="shrink-0"
      style={{ width: VIEW.width * SCALE, height: VIEW.height * SCALE, imageRendering: "pixelated" }}
    />
  );
}

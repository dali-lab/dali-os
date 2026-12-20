import { useEffect, useState } from "react";

export const HUD_BASE = { width: 1440, height: 900 } as const;
export const HUD_MAX = 2;

// How much to enlarge the game's buttons and labels on screens bigger than a laptop.
export function hudScale(viewWidth: number, viewHeight: number): number {
  const fit = Math.min(viewWidth / HUD_BASE.width, viewHeight / HUD_BASE.height);
  return Math.min(HUD_MAX, Math.max(1, Math.round(fit * 20) / 20));
}

export function useHudScale(): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const update = () => setScale(hudScale(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return scale;
}

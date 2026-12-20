import { useEffect, useState } from "react";

export const LOADING_SEGMENTS = 10;
export const LOADING_FADE_MS = 400;

export function usePreload(srcs: readonly string[]): { loaded: number; total: number } {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoaded(0);
    const imgs = srcs.map((src) => {
      const img = new Image();
      const done = () => {
        if (!cancelled) setLoaded((n) => n + 1);
      };
      img.onload = done;
      img.onerror = done;
      img.src = src;
      return img;
    });
    return () => {
      cancelled = true;
      for (const img of imgs) img.onload = img.onerror = null;
    };
  }, [srcs]);
  return { loaded: Math.min(loaded, srcs.length), total: srcs.length };
}

export function LabLoading({ progress }: { progress: number }) {
  const done = progress >= 1;
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setGone(true), LOADING_FADE_MS);
    return () => clearTimeout(t);
  }, [done]);
  if (gone) return null;
  const filled = Math.floor(Math.min(1, progress) * LOADING_SEGMENTS);
  return (
    <div className="ag-loading" data-done={done || undefined} aria-hidden={done || undefined}>
      <div className="ag-loading-blocks" aria-hidden>
        {["d", "a", "l", "i"].map((k) => (
          <i key={k} />
        ))}
      </div>
      <p className="ag-loading-label">Loading the lab</p>
      <div
        className="ag-loading-bar"
        role="progressbar"
        aria-label="Loading the lab"
        aria-valuemin={0}
        aria-valuemax={LOADING_SEGMENTS}
        aria-valuenow={filled}
      >
        {Array.from({ length: LOADING_SEGMENTS }, (_, i) => (
          <i key={i} data-on={i < filled || undefined} />
        ))}
      </div>
    </div>
  );
}

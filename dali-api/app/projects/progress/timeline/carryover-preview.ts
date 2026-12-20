import { useEffect, useState } from "react";

export type CarryoverPreview = { sourceTerm: string | null; count: number };

export function carryoverUrl(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/epics/carryover`;
}

export function useCarryoverPreview(projectId: string, active: boolean, reloadKey = 0): CarryoverPreview | null {
  const [preview, setPreview] = useState<{ projectId: string; value: CarryoverPreview } | null>(null);

  useEffect(() => {
    if (!active) return;
    let live = true;
    fetch(carryoverUrl(projectId), { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as { sourceTerm?: string | null; epics?: unknown[] };
        if (live) {
          setPreview({
            projectId,
            value: { sourceTerm: body.sourceTerm ?? null, count: Array.isArray(body.epics) ? body.epics.length : 0 },
          });
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projectId, active, reloadKey]);

  return active && preview?.projectId === projectId ? preview.value : null;
}

export function planEmptyBody(preview: CarryoverPreview | null): string {
  if (!preview || preview.count === 0) return "Plan this term's epics.";
  if (!preview.sourceTerm) return "Plan this term's epics, or bring over unfinished ones from an earlier term.";
  return `Plan this term's epics, or bring over the ones ${preview.sourceTerm} didn't finish.`;
}

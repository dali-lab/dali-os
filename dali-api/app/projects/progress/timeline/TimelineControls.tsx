import { useState } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { useSearchParams } from "react-router";
import { Menu, MenuItem } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Segmented } from "~/components/ui/Segmented";
import { useEpicManagement, useProgress } from "../context";
import { CarryoverDialog } from "./CarryoverDialog";
import {
  applyEpicScopeToParams,
  applyTermToParams,
  applyZoomToParams,
  parseEpicScope,
  parseZoom,
  stepTerm,
  TIMELINE_PARAMS,
  type TimelineEpicScope,
  type TimelineZoom,
} from "./params";
import { pickTerm, type TermInput } from "./sources";

type DatedEpic = { startsAt: string | null; endsAt: string | null };

export function termHasDatedEpics(epics: readonly DatedEpic[], term: TermInput | null): boolean {
  if (!term) return false;
  const start = Date.parse(term.startsAt);
  const end = Date.parse(term.endsAt);
  return epics.some((e) => {
    const from = Date.parse(e.startsAt ?? e.endsAt ?? "");
    const to = Date.parse(e.endsAt ?? e.startsAt ?? "");
    return Number.isFinite(from) && Number.isFinite(to) && to >= start && from <= end;
  });
}

function CarryoverMenu() {
  const { timeline, data, canEdit, projectId } = useProgress();
  const enabled = useEpicManagement();
  const [open, setOpen] = useState(false);
  const current = pickTerm(timeline?.terms ?? [], data.todayMs, null);
  const show =
    enabled &&
    canEdit &&
    !!current &&
    !termHasDatedEpics(timeline?.epics ?? [], current);
  if (!show) return null;
  return (
    <>
      <Menu ariaLabel="More timeline actions" align="right" trigger={<IconButton label="More" icon={MoreHorizontal} />}>
        <MenuItem onSelect={() => setOpen(true)}>Bring over unfinished epics</MenuItem>
      </Menu>
      <CarryoverDialog projectId={projectId} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function useTimelineParams() {
  const { boardKind } = useProgress();
  const [params, setParams] = useSearchParams();
  const write = (mutate: (p: URLSearchParams) => void) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        mutate(next);
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  return {
    zoom: parseZoom(params.get(TIMELINE_PARAMS.zoom), boardKind),
    termParam: params.get(TIMELINE_PARAMS.term),
    epicScope: parseEpicScope(params.get(TIMELINE_PARAMS.epics)),
    setZoom: (zoom: TimelineZoom) => write((p) => applyZoomToParams(p, zoom)),
    setTerm: (code: string | null) => write((p) => applyTermToParams(p, code)),
    setEpicScope: (scope: TimelineEpicScope) => write((p) => applyEpicScopeToParams(p, scope)),
    write,
  };
}

export function TimelineControls() {
  const { timeline, data, boardKind } = useProgress();
  const { zoom, termParam, epicScope, setZoom, setTerm, setEpicScope } = useTimelineParams();
  const terms = timeline?.terms ?? [];
  if (terms.length === 0) return null;
  const codes = [...terms].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((t) => t.code);
  const shown = pickTerm(terms, data.todayMs, termParam)?.code ?? null;
  const prev = stepTerm(codes, shown, -1);
  const next = stepTerm(codes, shown, 1);
  return (
    <div className="flex flex-1 flex-wrap items-center gap-2" data-timeline-controls>
      <Segmented
        ariaLabel="Timeline zoom"
        value={zoom}
        onChange={setZoom}
        options={[
          { value: "term", label: "Term" },
          boardKind === "EducationBoard" ? { value: "year", label: "Year" } : { value: "all", label: "All terms" },
        ]}
      />
      {zoom === "term" && shown && (
        <div className="flex items-center gap-1">
          <IconButton label="Previous term" icon={ChevronLeft} disabled={!prev} onClick={() => setTerm(prev)} />
          <span className="min-w-12 text-center text-sm font-medium text-foreground">{shown}</span>
          <IconButton label="Next term" icon={ChevronRight} disabled={!next} onClick={() => setTerm(next)} />
        </div>
      )}
      {zoom === "term" && boardKind === "Standard" && (
        <Segmented
          ariaLabel="Epics shown"
          size="sm"
          className="ml-auto"
          value={epicScope}
          onChange={setEpicScope}
          options={[
            { value: "term", label: "This term" },
            { value: "all", label: "All epics" },
          ]}
        />
      )}
      <CarryoverMenu />
    </div>
  );
}

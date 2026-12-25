import { useState } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { useProgressView } from "../hooks";
import { useSearchParams } from "react-router";
import { Menu, MenuItem , Select } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Toggle } from "~/components/ui/Toggle";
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
      <Menu ariaLabel="Actions for the timeline" align="right" trigger={<IconButton label="Actions for the timeline" icon={MoreHorizontal} />}>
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
  const { unified } = useProgressView();
  return unified ? <TermStepper /> : <LegacyTimelineControls />;
}

function TermStepper() {
  const { timeline, data, boardKind } = useProgress();
  const { zoom, termParam, write } = useTimelineParams();
  const terms = timeline?.terms ?? [];
  if (terms.length === 0) return null;
  const sorted = [...terms].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const codes = sorted.map((t) => t.code);
  const shown = pickTerm(terms, data.todayMs, termParam)?.code ?? null;
  const wide = zoom !== "term";
  const prev = wide ? null : stepTerm(codes, shown, -1);
  const next = wide ? null : stepTerm(codes, shown, 1);
  const wideZoom: TimelineZoom = boardKind === "EducationBoard" ? "year" : "all";
  const wideLabel = boardKind === "EducationBoard" ? "Whole year" : "All terms";
  const go = (code: string | null) =>
    write((p) => {
      applyZoomToParams(p, "term");
      applyTermToParams(p, code);
    });
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Term" data-timeline-controls>
      <IconButton label="Previous term" icon={ChevronLeft} disabled={!prev} onClick={() => go(prev)} />
      <Menu
        ariaLabel="Choose term"
        trigger={
          <button
            type="button"
            className="inline-flex h-8 min-w-0 items-center rounded-lg px-2.5 text-sm font-medium tabular-nums text-foreground transition-colors hover:bg-muted/60 touch:h-[40px]"
          >
            {wide ? wideLabel : shown}
          </button>
        }
      >
        <MenuItem onSelect={() => write((p) => applyZoomToParams(p, wideZoom))}>{wideLabel}</MenuItem>
        {codes.map((code) => (
          <MenuItem key={code} onSelect={() => go(code)}>
            {code}
          </MenuItem>
        ))}
      </Menu>
      <IconButton label="Next term" icon={ChevronRight} disabled={!next} onClick={() => go(next)} />
      <CarryoverMenu />
    </div>
  );
}

function LegacyTimelineControls() {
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
      <Select
        ariaLabel="Timeline range"
        size="sm"
        buttonClassName="w-36"
        value={zoom}
        onChange={setZoom}
        options={[
          { value: "term", label: "One term" },
          boardKind === "EducationBoard" ? { value: "year", label: "Whole year" } : { value: "all", label: "All terms" },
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
        <Toggle
          tone="os"
          className="ml-auto"
          label="Epics from other terms"
          checked={epicScope === "all"}
          onChange={(e) => setEpicScope(e.target.checked ? "all" : "term")}
        />
      )}
      <CarryoverMenu />
    </div>
  );
}

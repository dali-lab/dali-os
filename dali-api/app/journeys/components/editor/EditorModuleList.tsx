import { useState } from "react";
import { AlertTriangle, ChevronDown, FileText, Folder, ListChecks, PlayCircle, Presentation } from "lucide-react";
import { cn } from "~/lib/cn";
import { getLabInfo, moduleItemCount, moduleTitle, richDocHas } from "~/journeys/lib/journey";
import type { JourneyModule, Journey } from "~/journeys/lib/types";
import { ItemRow, SectionLabel } from "../ModuleListView";

export type ModuleEditorTab = "details" | "pages" | "slides" | "lab" | "quiz";

function EditableSections({ mod, onSelect }: { mod: JourneyModule; onSelect: (tab: ModuleEditorTab) => void }) {
  const lab = getLabInfo(mod);
  const icon = "h-[18px] w-[18px]";
  const hasContent = mod.pages.length > 0 || Boolean(mod.slides?.length);
  const hasAssignments = Boolean(lab || mod.quiz);
  if (!hasContent && !hasAssignments) {
    return <p className="px-2 text-sm text-os-muted">Nothing in this module yet.</p>;
  }
  return (
    <div className="space-y-5">
      {hasContent && (
        <section aria-label="Content">
          <SectionLabel>Content</SectionLabel>
          {mod.pages.map((page) => (
            <ItemRow
              key={page.id}
              onSelect={() => onSelect("pages")}
              icon={richDocHas(page.content, "video") ? <PlayCircle className={icon} aria-hidden /> : <FileText className={icon} aria-hidden />}
              kind="Page"
              title={page.title || "Untitled page"}
            />
          ))}
          {mod.slides && mod.slides.length > 0 && (
            <ItemRow
              onSelect={() => onSelect("slides")}
              icon={<Presentation className={icon} aria-hidden />}
              kind="Slides"
              title={`${mod.slides.length} ${mod.slides.length === 1 ? "slide" : "slides"}`}
            />
          )}
        </section>
      )}
      {hasAssignments && (
        <section aria-label="Assignments">
          <SectionLabel>Assignments</SectionLabel>
          {lab && <ItemRow onSelect={() => onSelect("lab")} icon={<Folder className={icon} aria-hidden />} kind="Assignment" title={lab.title} meta={lab.meta} />}
          {mod.quiz && (
            <ItemRow
              onSelect={() => onSelect("quiz")}
              icon={<ListChecks className={icon} aria-hidden />}
              kind="Quiz"
              title={mod.quiz.title}
              meta={`${mod.quiz.questions.length} questions`}
            />
          )}
        </section>
      )}
    </div>
  );
}

/** The editor's list layout: the learner list's outlined cards, where picking a module or one of its rows opens it in the editor beside them. */
export function EditorModuleList({
  journey,
  selectedId,
  issueCounts,
  onSelect,
}: {
  journey: Journey;
  selectedId: string | null;
  issueCounts: Record<string, number>;
  onSelect: (moduleId: string, tab?: ModuleEditorTab) => void;
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (journey.modules.length === 0) {
    return <p className="px-4 py-3 text-sm text-os-muted">No modules yet. Add the first one.</p>;
  }
  return (
    <ol className="space-y-4">
      {journey.modules.map((mod, i) => {
        const issues = issueCounts[mod.id] ?? 0;
        const count = moduleItemCount(mod);
        const selected = mod.id === selectedId;
        const open = !collapsed.has(mod.id);
        return (
          <li
            key={mod.id}
            className={cn(
              "overflow-hidden rounded-os-card border bg-os-card transition-colors",
              selected ? "border-os-accent" : "border-os-container",
            )}
          >
            <div className="flex items-stretch">
              <button
                type="button"
                onClick={() => toggle(mod.id)}
                aria-expanded={open}
                aria-label={`${open ? "Collapse" : "Expand"} ${moduleTitle(mod)}`}
                className="flex w-12 shrink-0 items-center justify-center text-os-grey transition-colors hover:bg-os-hover"
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => onSelect(mod.id, "details")}
                aria-pressed={selected}
                className="flex min-w-0 flex-1 items-center gap-4 py-4 pr-5 text-left transition-colors hover:bg-os-hover"
              >
                <span className="w-6 shrink-0 text-center text-base font-semibold tabular-nums text-os-grey">{i + 1}</span>
                <span className="h-6 w-px shrink-0 bg-os-container" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-base font-semibold">{moduleTitle(mod)}</span>
                <span className="shrink-0 text-sm text-os-grey">
                  {count} {count === 1 ? "item" : "items"}
                </span>
                {issues > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-os-amber">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                    {issues}
                  </span>
                )}
              </button>
            </div>
            {open && (
              <div className="space-y-4 border-t border-os-container px-5 pb-5 pt-4">
                {mod.summary && <p className="px-2 text-[15px] leading-6 text-os-grey">{mod.summary}</p>}
                <EditableSections mod={mod} onSelect={(tab) => onSelect(mod.id, tab)} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

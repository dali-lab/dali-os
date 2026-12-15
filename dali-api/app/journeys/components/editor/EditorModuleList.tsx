import { useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ChevronDown,
  FileText,
  Folder,
  ListChecks,
  Maximize2,
  PlayCircle,
  Plus,
  Presentation,
  Trash2,
  X,
} from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Select } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";
import { cn } from "~/lib/cn";
import { getLabInfo, moduleItemCount, moduleTitle, richDocHas, richDocWordCount } from "~/journeys/lib/journey";
import {
  addDependency,
  canAddDependency,
  createPage,
  removeDependency,
  removeModule,
  updateModule,
} from "~/journeys/lib/journey-edit";
import type { JourneyIssue } from "~/journeys/lib/journey-validation";
import type { Journey, JourneyModule, LessonPage } from "~/journeys/lib/types";
import { SectionLabel } from "../ModuleListView";
import { FullscreenEditor } from "./FullscreenEditor";
import { LabTab } from "./LabTab";
import { QuizTab } from "./QuizTab";
import { SlidesTab } from "./SlidesTab";
import { PageDocumentWorkspace } from "./pages/PageDocumentWorkspace";

type Panel = "slides" | "lab" | "quiz";
const ICON = "h-[18px] w-[18px]";

function Row({ icon, kind, children, actions }: { icon: ReactNode; kind: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="group flex items-center gap-3 rounded-os-item px-2 py-1.5 text-[15px] transition-colors hover:bg-os-hover focus-within:bg-os-hover">
      <span className="shrink-0 text-os-muted">{icon}</span>
      <span className="shrink-0 font-semibold text-foreground">{kind}:</span>
      <span className="flex min-w-0 flex-1 items-center gap-2">{children}</span>
      <span className="flex shrink-0 items-center gap-0.5">{actions}</span>
    </div>
  );
}

function AddRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={buttonClasses("ghost", "xs", "mt-1")}>
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {label}
    </button>
  );
}

function ModuleCard({
  index,
  journey,
  mod,
  issues,
  onChange,
}: {
  index: number;
  journey: Journey;
  mod: JourneyModule;
  issues: JourneyIssue[];
  onChange: (fn: (j: Journey) => Journey) => void;
}) {
  const dialog = useDialog();
  const [open, setOpen] = useState(true);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [pagesOpenAt, setPagesOpenAt] = useState<string | null | undefined>(undefined);
  const update = (fn: (m: JourneyModule) => JourneyModule) => onChange((d) => updateModule(d, mod.id, fn));
  const setPages = (fn: (pages: LessonPage[]) => LessonPage[]) => update((m) => ({ ...m, pages: fn(m.pages) }));
  const togglePanel = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  const count = moduleItemCount(mod);
  const lab = getLabInfo(mod);
  const slides = mod.slides ?? [];
  const prerequisites = mod.dependsOn.map((id) => journey.modules.find((m) => m.id === id)).filter((m): m is JourneyModule => Boolean(m));
  const candidates = journey.modules.filter((m) => canAddDependency(journey, mod.id, m.id));

  const deletePage = async (page: LessonPage) => {
    const ok = await dialog.confirm({
      title: `Delete ${page.title.trim() || "this page"}?`,
      confirmLabel: "Delete page",
      tone: "destructive",
    });
    if (ok) setPages((ps) => ps.filter((p) => p.id !== page.id));
    return ok;
  };

  const deleteModule = async () => {
    const ok = await dialog.confirm({
      title: `Delete ${moduleTitle(mod)}?`,
      description: "Its pages, slides, lab and quiz go with it. Modules that built on it lose that prerequisite.",
      confirmLabel: "Delete module",
      tone: "destructive",
    });
    if (ok) onChange((d) => removeModule(d, mod.id));
  };

  const addPage = () => {
    const p = createPage();
    setPages((ps) => [...ps, p]);
    setPagesOpenAt(p.id);
  };

  const panelBody = (p: Panel) => (
    <div className="mt-2 rounded-os-item bg-os-well p-4">
      {p === "slides" && <SlidesTab module={mod} onChange={update} />}
      {p === "lab" && <LabTab module={mod} onChange={update} />}
      {p === "quiz" && <QuizTab module={mod} onChange={update} />}
    </div>
  );

  return (
    <li className="overflow-hidden rounded-os-card border border-os-container bg-os-card">
      <div className="flex items-center gap-4 px-2 py-2 pr-5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${moduleTitle(mod)}`}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-os-item text-os-grey transition-colors hover:bg-os-hover"
        >
          <ChevronDown className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")} aria-hidden />
        </button>
        <span className="w-6 shrink-0 text-center text-base font-semibold tabular-nums text-os-grey">{index + 1}</span>
        <span className="h-6 w-px shrink-0 bg-os-container" aria-hidden />
        <TextInput
          variant="bare"
          aria-label="Module title"
          value={mod.title}
          placeholder="Untitled module"
          onChange={(e) => update((m) => ({ ...m, title: e.target.value }))}
          className="min-w-0 flex-1 text-base font-semibold"
        />
        <span className="shrink-0 text-sm text-os-grey">
          {count} {count === 1 ? "item" : "items"}
        </span>
        {issues.length > 0 && (
          <span title={issues.map((i) => i.message).join("\n")} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-os-amber">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
            {issues.length}
          </span>
        )}
      </div>

      {open && (
        <div className="space-y-5 border-t border-os-container px-5 pb-5 pt-4">
          <div className="space-y-2 px-2">
            <TextArea
              variant="bare"
              autosize
              rows={1}
              aria-label="Module summary"
              value={mod.summary}
              placeholder="Add a summary learners see on the map"
              onChange={(e) => update((m) => ({ ...m, summary: e.target.value }))}
              className="w-full text-[15px] leading-6 text-os-grey"
            />
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-os-grey">
              <label className="flex items-center gap-2">
                <span>Time</span>
                <TextInput
                  variant="bare"
                  aria-label="Estimated time"
                  value={mod.duration}
                  placeholder="20 min"
                  chars={8}
                  onChange={(e) => update((m) => ({ ...m, duration: e.target.value }))}
                  className="text-foreground"
                />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <span>Requires</span>
                {prerequisites.length === 0 && <span className="text-os-muted">nothing</span>}
                {prerequisites.map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-os-container py-0.5 pl-2.5 pr-1 text-xs text-foreground">
                    {moduleTitle(p)}
                    <button
                      type="button"
                      aria-label={`Remove ${moduleTitle(p)} as a prerequisite`}
                      onClick={() => onChange((d) => removeDependency(d, mod.id, p.id))}
                      className="grid h-4 w-4 place-items-center rounded-full text-os-grey transition-colors hover:bg-os-hover hover:text-foreground"
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  </span>
                ))}
                {candidates.length > 0 && (
                  <Select
                    ariaLabel="Add a prerequisite"
                    placeholder="Add"
                    value=""
                    options={candidates.map((c) => ({ value: c.id, label: moduleTitle(c) }))}
                    onChange={(prereq: string) => prereq && onChange((d) => addDependency(d, mod.id, prereq))}
                  />
                )}
              </div>
            </div>
          </div>

          <section aria-label="Content">
            <SectionLabel>Content</SectionLabel>
            {mod.pages.map((page) => (
              <Row
                key={page.id}
                icon={richDocHas(page.content, "video") ? <PlayCircle className={ICON} aria-hidden /> : <FileText className={ICON} aria-hidden />}
                kind="Page"
                actions={
                  <>
                    <span className="mr-1 text-xs text-os-muted">{richDocWordCount(page.content)} words</span>
                    <IconButton label="Open page editor" icon={Maximize2} onClick={() => setPagesOpenAt(page.id)} />
                    <IconButton label="Delete page" icon={Trash2} tone="destructive" onClick={() => deletePage(page)} />
                  </>
                }
              >
                <TextInput
                  variant="bare"
                  aria-label="Page title"
                  value={page.title}
                  placeholder="Untitled page"
                  onChange={(e) => setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, title: e.target.value } : p)))}
                  className="w-full min-w-0"
                />
              </Row>
            ))}
            <AddRow label="Add page" onClick={addPage} />
            {slides.length > 0 ? (
              <>
                <Row
                  icon={<Presentation className={ICON} aria-hidden />}
                  kind="Slides"
                  actions={
                    <button type="button" onClick={() => togglePanel("slides")} aria-expanded={panel === "slides"} className={buttonClasses("ghost", "xs")}>
                      {panel === "slides" ? "Done" : "Edit"}
                    </button>
                  }
                >
                  <span className="truncate text-foreground">{slides.length} {slides.length === 1 ? "slide" : "slides"}</span>
                </Row>
                {panel === "slides" && panelBody("slides")}
              </>
            ) : (
              <>
                <AddRow label="Add slides" onClick={() => togglePanel("slides")} />
                {panel === "slides" && panelBody("slides")}
              </>
            )}
          </section>

          <section aria-label="Assignments">
            <SectionLabel>Assignments</SectionLabel>
            {lab ? (
              <>
                <Row
                  icon={<Folder className={ICON} aria-hidden />}
                  kind="Assignment"
                  actions={
                    <button type="button" onClick={() => togglePanel("lab")} aria-expanded={panel === "lab"} className={buttonClasses("ghost", "xs")}>
                      {panel === "lab" ? "Done" : "Edit"}
                    </button>
                  }
                >
                  <span className="truncate text-foreground">{lab.title}</span>
                  <span className="shrink-0 text-xs text-os-muted">{lab.meta}</span>
                </Row>
                {panel === "lab" && panelBody("lab")}
              </>
            ) : (
              <>
                <AddRow label="Add a lab" onClick={() => togglePanel("lab")} />
                {panel === "lab" && panelBody("lab")}
              </>
            )}
            {mod.quiz ? (
              <>
                <Row
                  icon={<ListChecks className={ICON} aria-hidden />}
                  kind="Quiz"
                  actions={
                    <button type="button" onClick={() => togglePanel("quiz")} aria-expanded={panel === "quiz"} className={buttonClasses("ghost", "xs")}>
                      {panel === "quiz" ? "Done" : "Edit"}
                    </button>
                  }
                >
                  <span className="truncate text-foreground">{mod.quiz.title}</span>
                  <span className="shrink-0 text-xs text-os-muted">{mod.quiz.questions.length} questions</span>
                </Row>
                {panel === "quiz" && panelBody("quiz")}
              </>
            ) : (
              <>
                <AddRow label="Add a quiz" onClick={() => togglePanel("quiz")} />
                {panel === "quiz" && panelBody("quiz")}
              </>
            )}
          </section>

          <div className="flex justify-end px-2">
            <button type="button" onClick={deleteModule} className={buttonClasses("ghost", "sm", "hover:text-destructive")}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              Delete module
            </button>
          </div>
        </div>
      )}

      <FullscreenEditor
        open={pagesOpenAt !== undefined}
        title={`${moduleTitle(mod)} · Pages`}
        subtitle="Changes save to your draft as you type"
        onClose={() => setPagesOpenAt(undefined)}
      >
        <PageDocumentWorkspace pages={mod.pages} initialPageId={pagesOpenAt ?? null} onChangePages={setPages} onDeletePage={deletePage} />
      </FullscreenEditor>
    </li>
  );
}

/** The editor's list layout: every module is an outlined card you edit in place, with no separate panel. */
export function EditorModuleList({
  journey,
  issues,
  onChange,
}: {
  journey: Journey;
  issues: JourneyIssue[];
  onChange: (fn: (j: Journey) => Journey) => void;
}) {
  if (journey.modules.length === 0) {
    return <p className="px-4 py-3 text-sm text-os-muted">No modules yet. Add the first one.</p>;
  }
  return (
    <ol className="space-y-5">
      {journey.modules.map((mod, i) => (
        <ModuleCard key={mod.id} index={i} journey={journey} mod={mod} issues={issues.filter((x) => x.moduleId === mod.id)} onChange={onChange} />
      ))}
    </ol>
  );
}

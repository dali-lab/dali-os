import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronDown, FileText, Folder, ListChecks, Lock, PlayCircle, Presentation } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { activityKey, getLabInfo, getModuleStatus, moduleItemCount, moduleTitle, richDocHas } from "~/journeys/lib/journey";
import type { Journey, JourneyModule } from "~/journeys/lib/types";
import { StatusChip } from "./StatusChip";

export function SectionLabel({ children }: { children: ReactNode }) {
  return <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-os-muted">{children}</h3>;
}

export function ItemRow({
  href = null,
  onSelect,
  icon,
  kind,
  title,
  meta,
  done,
  locked = false,
}: {
  href?: string | null;
  onSelect?: () => void;
  icon: ReactNode;
  kind: string;
  title: string;
  meta?: string;
  done?: boolean;
  locked?: boolean;
}) {
  const body = (
    <>
      <span className="shrink-0 text-os-muted">{locked ? <Lock className="h-[18px] w-[18px]" aria-hidden /> : icon}</span>
      <span className="min-w-0 flex-1 truncate">
        <span className={cn("font-semibold", locked ? "text-os-muted" : "text-foreground")}>{kind}:</span>{" "}
        <span className={locked ? "text-os-muted" : href ? "text-foreground" : "text-os-grey"}>{title}</span>
        {meta && <span className="ml-2 text-xs text-os-muted">{meta}</span>}
      </span>
      {done && <Pill dot="success">Completed</Pill>}
    </>
  );
  const cls = "flex items-center gap-3 rounded-os-item px-2 py-3 text-[15px]";
  if (onSelect) {
    return (
      <button type="button" onClick={onSelect} className={cn(cls, "w-full text-left transition-colors hover:bg-os-hover")}>
        {body}
      </button>
    );
  }
  return href ? (
    <Link to={href} className={cn(cls, "transition-colors hover:bg-os-hover")}>
      {body}
    </Link>
  ) : (
    <span className={cn(cls, locked && "cursor-not-allowed select-none")} aria-disabled={locked || undefined}>
      {body}
    </span>
  );
}

function ModuleSections({
  mod,
  basePath,
  locked,
  completed,
}: {
  mod: JourneyModule;
  basePath: string;
  locked: boolean;
  completed: ReadonlySet<string>;
}) {
  const lab = getLabInfo(mod);
  const at = (query: string) => (locked ? null : `${basePath}/${mod.id}?${query}`);
  const hasContent = mod.pages.length > 0 || Boolean(mod.slides?.length);
  const hasAssignments = Boolean(lab || mod.quiz);
  const icon = "h-[18px] w-[18px]";
  return (
    <div className="space-y-5">
      {hasContent && (
        <section aria-label="Content">
          <SectionLabel>Content</SectionLabel>
          {mod.pages.map((page, i) => (
            <ItemRow
              key={page.id}
              href={at(`page=${i}`)}
              icon={richDocHas(page.content, "video") ? <PlayCircle className={icon} aria-hidden /> : <FileText className={icon} aria-hidden />}
              kind="Page"
              title={page.title}
              locked={locked}
            />
          ))}
          {mod.slides && mod.slides.length > 0 && (
            <ItemRow
              href={at("view=slides")}
              icon={<Presentation className={icon} aria-hidden />}
              kind="Slides"
              title={`${mod.slides.length} ${mod.slides.length === 1 ? "slide" : "slides"}`}
              locked={locked}
            />
          )}
        </section>
      )}
      {hasAssignments && (
        <section aria-label="Assignments">
          <SectionLabel>Assignments</SectionLabel>
          {lab && (
            <ItemRow
              href={at("view=lab")}
              icon={<Folder className={icon} aria-hidden />}
              kind="Assignment"
              title={lab.title}
              meta={lab.meta}
              done={completed.has(activityKey(mod.id, "lab"))}
              locked={locked}
            />
          )}
          {mod.quiz && (
            <ItemRow
              href={at("view=quiz")}
              icon={<ListChecks className={icon} aria-hidden />}
              kind="Quiz"
              title={mod.quiz.title}
              meta={`${mod.quiz.questions.length} questions`}
              done={completed.has(activityKey(mod.id, "quiz"))}
              locked={locked}
            />
          )}
        </section>
      )}
    </div>
  );
}

/** The journey's modules as outlined cards with their content and assignments, a separate view from the map. */
export function ModuleListView({
  journey,
  basePath,
  completed,
  openAll = false,
}: {
  journey: Journey;
  basePath: string;
  completed: ReadonlySet<string>;
  openAll?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(journey.modules.filter((m) => getModuleStatus(m, completed, openAll) === "locked").map((m) => m.id)),
  );
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <ol className="space-y-5">
      {journey.modules.map((mod, i) => {
        const status = getModuleStatus(mod, completed, openAll);
        const open = !collapsed.has(mod.id);
        const count = moduleItemCount(mod);
        return (
          <li key={mod.id} className={cn("overflow-hidden os-glass rounded-os-card", status === "locked" && "border-dashed bg-transparent opacity-70 saturate-50")}>
            <button
              type="button"
              onClick={() => toggle(mod.id)}
              aria-expanded={open}
              className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-os-hover"
            >
              <ChevronDown className={cn("h-4 w-4 shrink-0 text-os-grey transition-transform", !open && "-rotate-90")} aria-hidden />
              <span className="grid w-6 shrink-0 place-items-center text-center text-base font-semibold tabular-nums text-os-grey">{status === "locked" ? <Lock className="h-4 w-4" aria-hidden /> : i + 1}</span>
              <span className="h-6 w-px shrink-0 bg-os-container" aria-hidden />
              <span className={cn("min-w-0 flex-1 truncate text-base font-semibold", status === "locked" && "text-os-grey")}>{moduleTitle(mod)}</span>
              <span className="shrink-0 text-sm text-os-grey">
                {count} {count === 1 ? "item" : "items"}
              </span>
              <StatusChip status={status} />
            </button>
            {open && (
              <div className="space-y-4 border-t border-os-container px-5 pb-5 pt-4">
                {mod.summary && <p className="px-2 text-[15px] leading-6 text-os-grey">{mod.summary}</p>}
                <ModuleSections mod={mod} basePath={basePath} locked={status === "locked"} completed={completed} />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

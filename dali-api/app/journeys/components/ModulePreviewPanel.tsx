import { Link } from "react-router";
import { ArrowUpRight, Clock, FlaskConical, ListChecks, PlayCircle, Presentation, X } from "lucide-react";
import type { ReactNode } from "react";
import { buttonClasses } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { getLabInfo, getModuleStatus, hasSlides, moduleTitle, richDocHas, slideCount, slidesLabel } from "~/journeys/lib/journey";
import type { Journey, JourneyModule } from "~/journeys/lib/types";
import { StatusChip } from "./StatusChip";

const itemClass = "flex items-center gap-3 rounded-os-item px-2 py-2.5 text-sm";

function OutlineItem({ href, icon, children }: { href: string | null; icon: ReactNode; children: ReactNode }) {
  if (!href) {
    return (
      <span className={cn(itemClass, "text-os-muted")}>
        {icon}
        <span className="flex-1">{children}</span>
      </span>
    );
  }
  return (
    <Link to={href} className={cn(itemClass, "group text-foreground/85 transition-colors hover:bg-os-hover hover:text-foreground")}>
      {icon}
      <span className="flex-1">{children}</span>
      <ArrowUpRight className="size-icon-sm shrink-0 text-os-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
    </Link>
  );
}

/** A module's pages, slides, lab and quiz as links into it. Locked modules list them unlinked. */
export function ModuleContents({
  basePath,
  module: mod,
  locked,
  className,
}: {
  basePath: string;
  module: JourneyModule;
  locked: boolean;
  className?: string;
}) {
  const lab = getLabInfo(mod);
  const at = (query: string) => (locked ? null : `${basePath}/${mod.id}?${query}`);
  const iconClass = (accent: boolean) => cn("size-icon shrink-0", accent && !locked ? "text-os-accent-ink" : "text-os-muted");
  return (
    <ol className={cn("-mx-2 space-y-0.5", className)}>
      {mod.pages.map((page, i) => (
        <li key={page.id}>
          <OutlineItem
            href={at(`page=${i}`)}
            icon={
              richDocHas(page.content, "video") ? (
                <PlayCircle className="size-icon shrink-0 text-os-muted" aria-label="Includes video" />
              ) : (
                <span className="grid h-4 w-4 shrink-0 place-items-center text-xs tabular-nums text-os-muted">{i + 1}</span>
              )
            }
          >
            {page.title}
          </OutlineItem>
        </li>
      ))}
      {hasSlides(mod) && (
        <li>
          <OutlineItem href={at("view=slides")} icon={<Presentation className={iconClass(false)} aria-hidden />}>
            Slides<span className="text-os-muted"> · {slideCount(mod) ?? slidesLabel(mod)}</span>
          </OutlineItem>
        </li>
      )}
      {lab && (
        <li>
          <OutlineItem href={at("view=lab")} icon={<FlaskConical className={iconClass(true)} aria-hidden />}>
            Lab: {lab.title}
            <span className="text-os-muted"> · {lab.meta}</span>
          </OutlineItem>
        </li>
      )}
      {mod.quiz && (
        <li>
          <OutlineItem href={at("view=quiz")} icon={<ListChecks className={iconClass(true)} aria-hidden />}>
            Quiz: {mod.quiz.title}
            <span className="text-os-muted"> · {mod.quiz.questions.length} questions</span>
          </OutlineItem>
        </li>
      )}
    </ol>
  );
}

/** The selected module's details below the map: what's inside and what it builds on. */
export function ModulePreviewPanel({
  basePath,
  journey,
  module: mod,
  completed,
  openAll = false,
  onSelect,
}: {
  basePath: string;
  journey: Journey;
  module: JourneyModule;
  completed: ReadonlySet<string>;
  openAll?: boolean;
  onSelect: (moduleId: string | null) => void;
}) {
  const status = getModuleStatus(mod, completed, openAll);
  const locked = status === "locked";
  const moduleHref = `${basePath}/${mod.id}`;
  const prerequisites = mod.dependsOn
    .map((id) => journey.modules.find((m) => m.id === id))
    .filter((m): m is JourneyModule => Boolean(m));
  const missing = prerequisites.filter((p) => !completed.has(p.id));

  const action = locked ? (
    <p className="text-sm text-muted-foreground">Finish {missing.map(moduleTitle).join(" and ")} to unlock.</p>
  ) : (
    <Link to={moduleHref} className={buttonClasses(status === "completed" ? "secondary" : "primary")}>
      {status === "completed" ? "Review module" : "Start module"}
    </Link>
  );

  return (
    <aside
      aria-label={`${moduleTitle(mod)} details`}
      className="border border-border bg-card rounded-os-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 px-6 pt-5">
        <div className="min-w-0 max-w-2xl">
          <StatusChip status={status} />
          <h2 className="mt-3 text-lg font-semibold">{moduleTitle(mod)}</h2>
          {mod.summary && <p className="mt-2 text-sm leading-6 text-muted-foreground">{mod.summary}</p>}
          <p className="mt-3 flex items-center gap-1.5 text-sm text-os-muted">
            <Clock className="size-icon" aria-hidden />
            {mod.duration}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          <IconButton label="Close details" icon={X} onClick={() => onSelect(null)} />
        </div>
      </div>

      <section className="px-6 pb-6 pt-6">
        <h3 className="text-xs font-medium text-os-muted">Inside this module</h3>
        <ModuleContents
          basePath={basePath}
          module={mod}
          locked={locked}
          className="mt-2 md:columns-2 md:gap-x-10 [&>li]:break-inside-avoid"
        />
      </section>
    </aside>
  );
}

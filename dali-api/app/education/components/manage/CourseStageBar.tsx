import type { ReactNode } from "react";
import { cn } from "~/lib/cn";
import { OFFERING_STAGES, type OfferingStage } from "~/education/lib/studio-model";

/** Where the course is in its life, with the step that moves it on. */
export function CourseStageBar({ stage, action }: { stage: OfferingStage; action?: ReactNode }) {
  const at = OFFERING_STAGES.indexOf(stage);
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      <ol className="flex min-w-0 flex-1 basis-60 gap-1.5" aria-label="Course stage">
        {OFFERING_STAGES.map((s, i) => (
          <li key={s} className="min-w-0 flex-1" aria-current={i === at ? "step" : undefined}>
            <div className={cn("h-1 rounded-full", i < at ? "bg-muted-foreground" : i === at ? "bg-os-accent" : "bg-muted")} />
            <div
              className={cn(
                "mt-1.5 whitespace-nowrap text-xs",
                i === at ? "font-semibold text-os-accent-ink" : "text-muted-foreground max-sm:sr-only",
              )}
            >
              {s}
            </div>
          </li>
        ))}
      </ol>
      {action}
    </div>
  );
}

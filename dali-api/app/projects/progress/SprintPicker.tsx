import { ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { useProgress } from "./context";
import { useProgressView, useSprintSelection } from "./hooks";
import { SprintSettingsPopover } from "./SprintSettingsPopover";
import { allSprintsAvailable } from "./state";
import { sprintCaption } from "./sprints";

export function SprintPicker() {
  const { data } = useProgress();
  const { sprints, selected, current, isCurrent, all, canPrev, canNext, step, setSprint, setAll } = useSprintSelection();
  const { view } = useProgressView();
  if (data.anchor === "None") return null;

  return (
    <div className="inline-flex min-w-0 max-w-full items-center gap-0.5" role="group" aria-label="Sprint">
      <IconButton label="Previous sprint" icon={ChevronLeft} disabled={!canPrev} onClick={() => step(-1)} />
      <Popover
        ariaLabel="Sprint settings"
        trigger={(open) => (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            className={cn(
              "inline-flex h-8 min-w-0 items-center rounded-md px-2.5 text-sm font-medium tabular-nums text-foreground transition-colors hover:bg-muted/60 touch:h-[40px]",
              open && "bg-muted/60",
            )}
          >
            <span key={all ? "all" : (selected?.startsOn ?? "none")} className="min-w-0 truncate motion-safe:animate-fade-rise">
              {all ? "All sprints" : selected ? sprintCaption(selected, data.currentSprintStart, data.todayMs) : "No sprints"}
            </span>
          </button>
        )}
      >
        {(close) => (
          <div className="flex flex-col gap-2">
            {allSprintsAvailable(view) && !all && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAll();
                  close();
                }}
              >
                All sprints
              </Button>
            )}
            {!isCurrent && current && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSprint(current.startsOn);
                  close();
                }}
              >
                Go to current sprint
              </Button>
            )}
            <SprintSettingsPopover sprints={sprints} currentStart={data.currentSprintStart} onClose={close} />
          </div>
        )}
      </Popover>
      <IconButton label="Next sprint" icon={ChevronRight} disabled={!canNext} onClick={() => step(1)} />
    </div>
  );
}

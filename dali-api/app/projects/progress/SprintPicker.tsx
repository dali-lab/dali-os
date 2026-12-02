import { ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { useProgress } from "./context";
import { useProgressView, useSprintSelection } from "./hooks";
import { SprintSettingsPopover } from "./SprintSettingsPopover";
import { allSprintsAvailable } from "./state";
import { Pill } from "~/components/ui/Pill";
import { formatRange, sprintTitle } from "./sprints";

export function SprintPicker() {
  const { data } = useProgress();
  const { sprints, selected, current, isCurrent, all, canPrev, canNext, step, setSprint, setAll } = useSprintSelection();
  const { view } = useProgressView();
  if (data.anchor === "None") return null;

  return (
    <div className="inline-flex items-center gap-0.5" role="group" aria-label="Sprint">
      <IconButton label="Previous sprint" icon={ChevronLeft} disabled={!canPrev} onClick={() => step(-1)} />
      <Popover
        ariaLabel="Sprint settings"
        trigger={(open) => (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-md px-2.5 text-sm tabular-nums transition-colors hover:bg-muted/60",
              open && "bg-muted/60",
            )}
          >
            <span
              key={all ? "all" : (selected?.startsOn ?? "none")}
              className="inline-flex items-center gap-2 motion-safe:animate-fade-rise"
            >
              {all ? (
                <span className="font-semibold text-foreground">All sprints</span>
              ) : selected ? (
                <>
                  <span className="font-semibold text-foreground">{sprintTitle(selected)}</span>
                  <span className="text-xs text-os-grey">{formatRange(selected.startsOn, selected.endsOn)}</span>
                  {isCurrent && (
                    <Pill dot="success" size="xs">
                      Current
                    </Pill>
                  )}
                </>
              ) : (
                <span className="font-semibold text-foreground">No sprints</span>
              )}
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

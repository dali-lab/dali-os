import { ChevronLeft, ChevronRight } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { IconButton } from "~/components/ui/IconButton";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { useProgress } from "./context";
import { useSprintSelection } from "./hooks";
import { SprintSettingsPopover } from "./SprintSettingsPopover";
import { sprintCaption } from "./sprints";

export function SprintPicker() {
  const { data } = useProgress();
  const { sprints, selected, current, isCurrent, canPrev, canNext, step, setSprint } = useSprintSelection();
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
              "inline-flex h-8 items-center rounded-md px-2.5 text-sm font-medium tabular-nums text-foreground transition-colors hover:bg-muted/60",
              open && "bg-muted/60",
            )}
          >
            {selected ? sprintCaption(selected, data.currentSprintStart) : "No sprints"}
          </button>
        )}
      >
        {(close) => (
          <div className="flex flex-col gap-2">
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

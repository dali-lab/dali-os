import { Button } from "~/components/ui/Button";
import { Popover } from "~/components/ui/floating";
import { X } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import type { ProgressTask } from "../types";
import type { WrapUp } from "./model";

export function WrapUpBanner({
  wrapUp,
  anchor,
  editable,
  onDismiss,
  onToBacklog,
  onSplit,
}: {
  wrapUp: WrapUp;
  anchor: string;
  editable: boolean;
  onDismiss: () => void;
  onToBacklog: (task: ProgressTask) => void;
  onSplit: (task: ProgressTask) => void;
}) {
  const boundary = anchor === "Meeting" ? "meeting" : "week boundary";
  return (
    <div
      data-testid="wrap-up"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-os-item border border-border bg-os-card px-3 py-2.5 text-sm"
    >
      <div className="min-w-0">
        <div className="font-medium text-foreground">Sprint {wrapUp.previous.number} wrapped up</div>
        <div className="text-muted-foreground">
          Unfinished tasks moved into sprint {wrapUp.current.number} after the {boundary}.
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{wrapUp.done} done</span>
        <span>{wrapUp.moved.length} moved</span>
        {wrapUp.repeat > 0 && <span>{wrapUp.repeat} moved 3 sprints running</span>}
      </div>
      <div className="ml-auto flex items-center gap-1">
        <Popover
          align="right"
          ariaLabel="Moved tasks"
          trigger={
            <Button variant="secondary" size="sm">
              Review moved tasks
            </Button>
          }
        >
          <ul className="flex w-80 max-w-full flex-col gap-1 p-2" data-testid="wrap-up-list">
            {wrapUp.moved.map((t) => (
              <li key={t.id} className="flex items-center gap-2 rounded-os-item px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate text-sm text-foreground">{t.title}</span>
                {editable && (
                  <>
                    <Button variant="ghost" size="xs" onClick={() => onSplit(t)}>
                      Split
                    </Button>
                    <Button variant="ghost" size="xs" onClick={() => onToBacklog(t)}>
                      To backlog
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Popover>
        <IconButton label="Dismiss sprint summary" icon={X} onClick={onDismiss} />
      </div>
    </div>
  );
}

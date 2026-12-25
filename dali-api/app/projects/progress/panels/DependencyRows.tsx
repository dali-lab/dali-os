import { ArrowUpRight } from "lucide-react";
import { PANEL_FIELD, PanelFact, PanelFieldValue } from "~/components/PanelField";
import { IconButton } from "~/components/ui/IconButton";
import { MultiSelect } from "~/components/ui/floating";
import { StatusMark } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { isOpenStatus } from "~/projects/lib/blocked";
import type { TaskStatus } from "~/projects/lib/task-board";
import { TASK_STATUS_MEANING } from "../PropertyChip";
import { PanelRow } from "./fields";

export type DependencyItem = { id: string; label: string; status: TaskStatus };

function BlockerName({ item }: { item: DependencyItem }) {
  return (
    <span className="flex h-7 min-w-0 items-center gap-2" data-blocker={item.id}>
      <StatusMark meaning={TASK_STATUS_MEANING[item.status]} />
      <span className={cn("truncate", !isOpenStatus(item.status) && "font-normal text-muted-foreground")}>{item.label}</span>
    </span>
  );
}

/** What it waits on, and what waits on it. The first can be changed; the second comes from the others. */
export function DependencyRows({
  options,
  dependsOn,
  blockedBy,
  blocks,
  disabled,
  onChange,
  onOpen,
}: {
  options: { value: string; label: string; description?: string }[];
  dependsOn: string[];
  blockedBy: DependencyItem[];
  blocks: DependencyItem[];
  disabled: boolean;
  onChange: (next: string[]) => void;
  onOpen: (id: string) => void;
}) {
  const names = blockedBy.length > 0 && (
    <span className="flex min-w-0 flex-col">
      {blockedBy.map((item) => (
        <BlockerName key={item.id} item={item} />
      ))}
    </span>
  );
  return (
    <>
      <PanelRow label="Blocked by">
        {disabled || options.length === 0 ? (
          <PanelFact>{names}</PanelFact>
        ) : (
          <div className="min-w-0 touch:flex-1">
            <MultiSelect
              ariaLabel="Blocked by"
              values={dependsOn}
              options={options}
              chips={false}
              bare
              buttonClassName={PANEL_FIELD}
              renderTrigger={() => <PanelFieldValue add="Add blocker">{names}</PanelFieldValue>}
              onChange={onChange}
            />
          </div>
        )}
        {blockedBy.length > 0 && (
          <span className="relative z-10 flex shrink-0 flex-col">
            {blockedBy.map((item) => (
              <span key={item.id} className="flex h-7 items-center">
                <IconButton label={`Open ${item.label}`} icon={ArrowUpRight} onClick={() => onOpen(item.id)} />
              </span>
            ))}
          </span>
        )}
      </PanelRow>
      <PanelRow label="Blocks">
        <PanelFact>
          {blocks.length > 0 && (
            <span className="flex min-w-0 flex-col items-start">
              {blocks.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpen(item.id)}
                  className="h-7 max-w-full truncate text-left hover:underline touch:h-[40px]"
                >
                  {item.label}
                </button>
              ))}
            </span>
          )}
        </PanelFact>
      </PanelRow>
    </>
  );
}

/** The rows' items for a story or an epic, whose edges are only ids until its board knows them. */
export function pickItems(candidates: readonly DependencyItem[], ids: readonly string[]): DependencyItem[] {
  return ids.flatMap((id) => candidates.find((c) => c.id === id) ?? []);
}

import { useState } from "react";
import { SearchInput } from "~/components/ui/SearchInput";
import { MenuItem, MenuSeparator, MenuSub } from "~/components/ui/floating";
import type { TimelineRow } from "./sources";

export type PlanEpicChoice = { id: string; title: string };

export type PlanRowMenuProps = {
  row: TimelineRow;
  canMoveUp: boolean;
  canMoveDown: boolean;
  moveTargets: PlanEpicChoice[];
  deleteNote: string;
  onOpen: () => void;
  onRename: () => void;
  onAdd: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onMoveTo: (epicId: string) => void;
  onArchive: () => void;
  onDelete: () => void;
};

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function deleteNote(row: TimelineRow, epicTitle?: string): string {
  const tasks = row.total;
  if (row.kind === "epic") {
    const stories = row.children.length;
    const first = stories === 0 ? "It has no stories." : `Deletes its ${count(stories, "story", "stories")}.`;
    const second = tasks === 0 ? "" : ` ${count(tasks, "task stays", "tasks stay")}.`;
    return first + second;
  }
  if (tasks === 0) return "It has no tasks.";
  return `${count(tasks, "task stays", "tasks stay")}${epicTitle ? ` in ${epicTitle}` : ""}.`;
}

export function PlanRowMenuItems(props: PlanRowMenuProps) {
  const epic = props.row.kind === "epic";
  const noun = epic ? "epic" : "story";
  return (
    <>
      <MenuItem onSelect={props.onOpen}>{`Open ${noun}`}</MenuItem>
      <MenuItem onSelect={props.onRename}>Rename</MenuItem>
      <MenuItem onSelect={props.onAdd}>{epic ? "Add story" : "Add task"}</MenuItem>
      {!epic && <MoveToEpic targets={props.moveTargets} onPick={props.onMoveTo} />}
      <MenuSeparator />
      <MenuItem disabled={!props.canMoveUp} onSelect={props.onMoveUp}>Move up</MenuItem>
      <MenuItem disabled={!props.canMoveDown} onSelect={props.onMoveDown}>Move down</MenuItem>
      <MenuSeparator />
      <MenuItem onSelect={props.onArchive}>{`Archive ${noun}`}</MenuItem>
      <MenuItem destructive label={`Delete ${noun}`} onSelect={props.onDelete}>
        <span className="flex min-w-0 flex-col items-start text-left">
          <span>{`Delete ${noun}`}</span>
          <span data-delete-note className="text-xs font-normal text-muted-foreground">{props.deleteNote}</span>
        </span>
      </MenuItem>
    </>
  );
}

function MoveToEpic({ targets, onPick }: { targets: PlanEpicChoice[]; onPick: (epicId: string) => void }) {
  return (
    <MenuSub label="Move to epic" disabled={targets.length === 0}>
      <MoveToEpicList targets={targets} onPick={onPick} />
    </MenuSub>
  );
}

function MoveToEpicList({ targets, onPick }: { targets: PlanEpicChoice[]; onPick: (epicId: string) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? targets.filter((t) => t.title.toLowerCase().includes(q)) : targets;
  return (
    <>
      <div
        className="px-1 pb-1"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === " ") e.stopPropagation();
        }}
      >
        <SearchInput
          size="xs"
          autoFocus
          aria-label="Find an epic"
          placeholder="Find an epic"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {shown.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">No epics match</p>
      ) : (
        shown.map((t) => (
          <MenuItem key={t.id} label={t.title} onSelect={() => onPick(t.id)}>
            <span className="truncate">{t.title}</span>
          </MenuItem>
        ))
      )}
    </>
  );
}

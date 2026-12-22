import { ChevronRight, Layers, BookOpen } from "lucide-react";
import { Select } from "~/components/ui/floating";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import type { ParentIds } from "../panels/parent";

export type ItemKind = "epic" | "story" | "task";

export const kinds = [
  { value: "epic", label: "Epic" },
  { value: "story", label: "Story" },
  { value: "task", label: "Task" },
] satisfies { value: ItemKind; label: string }[];

type Choice = { id: string; title: string };
const CREATE = "__create__";
const field =
  "min-w-0 w-full rounded-md bg-os-bg px-2.5 py-2 text-sm text-os-fg hover:bg-os-container focus-visible:ring-2 focus-visible:ring-os-focus touch:min-h-11";

export function Hierarchy({
  kind,
  epics,
  stories,
  epicId,
  storyId,
  change,
  start,
}: ParentIds & {
  kind: "task" | "story";
  epics: Choice[];
  stories: TaskBoardOptions["stories"];
  change: (next: ParentIds) => void;
  start: (kind: ItemKind) => void;
}) {
  const children = epicId ? stories.filter((story) => story.epicId === epicId) : stories;
  return (
    <div className="mx-5 mb-4 flex flex-col gap-2 rounded-lg bg-os-well p-3 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-os-grey">
          <Layers className="size-3.5" aria-hidden /> Epic
        </div>
        <Select
          ariaLabel="Epic"
          buttonClassName={field}
          value={epicId}
          placeholder="Choose an epic"
          options={[
            ...(kind === "task" ? [{ value: "", label: "No epic" }] : []),
            { value: CREATE, label: "+ New epic" },
            ...epics.map((e) => ({ value: e.id, label: e.title })),
          ]}
          onChange={(id) => {
            if (id === CREATE) start("epic");
            else if (id !== epicId) change({ epicId: id, storyId: "" });
          }}
        />
      </div>
      {kind === "task" && (
        <>
          <ChevronRight className="mb-2.5 hidden size-4 text-os-muted sm:block" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-os-grey">
              <BookOpen className="size-3.5" aria-hidden /> Story
            </div>
            <Select
              ariaLabel="Story"
              buttonClassName={field}
              value={storyId}
              options={[
                { value: "", label: "No story" },
                { value: CREATE, label: "+ New story" },
                ...children.map((s) => ({
                  value: s.id,
                  label: s.title,
                  description: epicId ? undefined : epics.find((e) => e.id === s.epicId)?.title,
                })),
              ]}
              onChange={(id) => {
                if (id === CREATE) start("story");
                else change({ epicId: children.find((s) => s.id === id)?.epicId ?? epicId, storyId: id });
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

import { useState } from "react";
import { Link } from "react-router";
import { Check } from "lucide-react";
import { notifyTasksChanged } from "~/components/RsvpButtons";
import { SectionHeading } from "~/components/SectionHeading";
import { useOsChrome } from "~/components/os-chrome";
import { StatusTag } from "~/components/ui/Pill";
import { TOUCH_HIT_AREA } from "~/components/ui/touch-target";
import { useToast } from "~/components/ui/toast";
import { cn } from "~/lib/cn";
import { formatDay } from "~/lib/display";
import { groupByDue, projectWorkMeta, type ProjectWorkItem } from "~/lib/project-work";
import type { StatusWord } from "~/lib/status-meaning";

const STATUS_WORD: Record<ProjectWorkItem["status"], StatusWord> = {
  Todo: "To do",
  InProgress: "In progress",
  InReview: "In review",
};

/** Marks the pings about a task read. keepalive: opening the task may navigate away mid-request. */
export function clearPings(pings: string[]) {
  return Promise.all(
    pings.map((id) =>
      fetch(`/api/notifications/${id}/read`, { method: "POST", credentials: "include", keepalive: true }).catch(
        () => undefined,
      ),
    ),
  );
}

/** The endpoint a drag on the board uses, so assignee notifications and the GitHub mirror follow. */
export async function moveTask(id: string, status: "Done" | ProjectWorkItem["status"]) {
  const res = await fetch(`/api/tasks/${id}/move`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status, position: 0, ...(status !== "Done" && { undoDone: true }) }),
  });
  if (!res.ok) throw new Error(`move failed: ${res.status}`);
  return (await res.json()) as { canReopen?: boolean };
}

export type ProjectWorkRow = { item: ProjectWorkItem; pings: string[]; done: boolean };

/** Assigned project tasks by due date. A finished one stays in place, struck through, until the page reloads. */
export function ProjectWorkList({
  rows,
  onDone,
  onReopened,
}: {
  rows: ProjectWorkRow[];
  onDone: (item: ProjectWorkItem, pings: string[]) => void;
  onReopened: (item: ProjectWorkItem) => void;
}) {
  const chrome = useOsChrome();
  return (
    <div className="flex flex-col gap-6">
      {groupByDue(rows, (row) => row.item.dueAt).map((group) => (
        <section key={group.label} aria-label={group.label} className="flex flex-col gap-2">
          <SectionHeading title={group.label} count={group.rows.filter((r) => !r.done).length} />
          <ul className={cn(chrome.panel, "divide-y divide-border overflow-hidden")}>
            {group.rows.map((row) => (
              <WorkRow key={row.item.id} row={row} onDone={onDone} onReopened={onReopened} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function WorkRow({
  row: { item, pings, done },
  onDone,
  onReopened,
}: {
  row: ProjectWorkRow;
  onDone: (item: ProjectWorkItem, pings: string[]) => void;
  onReopened: (item: ProjectWorkItem) => void;
}) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const meta = projectWorkMeta(item);
  const overdue = !done && meta.kind === "overdue";

  async function save(work: () => Promise<void>, failed: string) {
    setSaving(true);
    try {
      await work();
      notifyTasksChanged();
    } catch {
      toast.error(failed);
    } finally {
      setSaving(false);
    }
  }

  const reopen = () =>
    save(async () => {
      await moveTask(item.id, item.status);
      onReopened(item);
    }, `Couldn't reopen ${item.title}. Open the task to change its status.`);

  const finish = () =>
    save(async () => {
      const canReopen = (await moveTask(item.id, "Done")).canReopen !== false;
      await clearPings(pings);
      onDone({ ...item, canReopen }, pings);
      toast.success(`${item.title} is done`, canReopen ? { actions: [{ label: "Undo", onClick: () => void reopen() }] } : undefined);
    }, `Couldn't mark ${item.title} done.`);

  return (
    <li className="group relative flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-os-hover">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={`${item.title} is done`}
        disabled={saving || (done && item.canReopen === false)}
        onClick={done ? reopen : finish}
        className={cn(
          TOUCH_HIT_AREA,
          "relative z-[1] grid size-[18px] shrink-0 place-items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
          done ? "border-os-green bg-os-green text-card" : "border-input text-transparent hover:border-os-green hover:text-os-green",
        )}
      >
        <Check className="size-icon-sm" aria-hidden />
      </button>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="min-w-0 flex-1 basis-40">
          <Link
            to={item.link}
            onClick={() => {
              if (pings.length) void clearPings(pings).then(notifyTasksChanged);
            }}
            className={cn(
              "block truncate text-sm font-semibold after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring",
              done ? "text-muted-foreground line-through" : "text-foreground",
            )}
          >
            {item.title}
          </Link>
          {!done && meta.kind === "stale" && <span className="block text-xs text-os-amber">{meta.text}</span>}
        </span>
        <span className="truncate text-sm text-muted-foreground max-md:max-w-[60%] md:w-44">{item.projectName}</span>
        <span
          className={cn(
            "shrink-0 text-sm md:order-1 md:w-24",
            overdue ? "font-semibold text-destructive" : "text-muted-foreground",
          )}
        >
          {item.dueAt ? formatDay(item.dueAt, "UTC") : null}
        </span>
        <span className="shrink-0 max-md:ml-auto md:w-28">
          <StatusTag word={done ? "Done" : STATUS_WORD[item.status]} />
        </span>
      </div>
    </li>
  );
}

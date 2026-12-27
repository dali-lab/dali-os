import { useEffect, useRef, useState } from "react";
import { useRevalidator } from "react-router";
import type { AttentionNotification, FeedTotals } from "~/components/AttentionPanel";
import type { ProjectWorkItem } from "~/lib/project-work";

// Same-window event that forces an immediate poll, so an action that changes
// the task list (e.g. confirming a task on Home) updates the sidebar at once
// instead of waiting up to a full poll interval. The shell relays the
// cross-frame `dali:tasksChanged` postMessage into this event — see Layout.tsx.
export const TASKS_CHANGED_EVENT = "dali:tasksChanged";

// Open task (todo). Mirrors the `Task` shape from ~/lib/tasks, but only the
// fields the sidebar needs — kept local so this client module doesn't import
// server code.
export type OpenTask = {
  id: string;
  title: string;
  body?: string | null;
  link: string | null;
  source?: "meeting" | "reminder" | "announcement" | "general";
  // Registry event; picks the drawer tab (see splitFeed).
  eventType?: string | null;
  // Self-clearing task (form to submit, onboarding) — opening its link must
  // not mark it read. Optional so a stale payload falls back to the old
  // behavior; the server refuses the read either way.
  hasAction?: boolean;
  // Deadline chip on the task card (ISO). Meeting tasks carry the occurrence
  // start; announcements an admin-set due date.
  dueAt?: string | null;
  // Self-clearing form todo: clears on submit, so it carries a confirmed
  // Dismiss instead of a plain "mark read" (see isSelfClearingFormTodo).
  formTodo?: boolean;
};

type Polled = {
  taskCount: number;
  // Open tasks on the General tab; undefined from a server that predates it.
  generalTaskCount?: number;
  tasks: OpenTask[];
  // The notification feed itself. The bell's panel renders these alongside the
  // tasks (meeting invites awaiting an RSVP, anything unread that isn't a
  // task), so one poll backs the badge, the list and the panel.
  items: AttentionNotification[];
  // Assigned project tasks (the Project work tab); empty while its flag is off.
  projectTasks: ProjectWorkItem[];
  // The true count behind projectTasks, which carries only the first page.
  projectTaskCount: number;
};

// Polls /api/notifications once and returns the open-task count and the
// open-task list. A single poll backs the sidebar Tasks group's count and list
// so they never disagree.
function usePolledCounts(): Polled {
  const [state, setState] = useState<Polled>({
    taskCount: 0,
    tasks: [],
    items: [],
    projectTasks: [],
    projectTaskCount: 0,
  });
  const { revalidate } = useRevalidator();
  // Stable ref so the once-mounted SSE listener always calls the latest
  // revalidate without needing to re-subscribe (mirrors StaffingBoard).
  const revalidateRef = useRef(revalidate);
  revalidateRef.current = revalidate;

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const res = await fetch("/api/notifications", { credentials: "include" });
        if (!res.ok) return;
        const json = (await res.json()) as {
          taskCount?: number;
          generalTaskCount?: number;
          tasks?: OpenTask[];
          items?: AttentionNotification[];
          projectTasks?: ProjectWorkItem[];
          projectTaskCount?: number;
        };
        if (cancelled) return;
        const tasks = Array.isArray(json.tasks) ? json.tasks : [];
        const projectTasks = Array.isArray(json.projectTasks) ? json.projectTasks : [];
        setState({
          taskCount:
            typeof json.taskCount === "number" ? json.taskCount : tasks.length,
          generalTaskCount:
            typeof json.generalTaskCount === "number" ? json.generalTaskCount : undefined,
          tasks,
          items: Array.isArray(json.items) ? json.items : [],
          projectTasks,
          projectTaskCount:
            typeof json.projectTaskCount === "number" ? json.projectTaskCount : projectTasks.length,
        });
      } catch {
        // Polling errors are benign; we'll try again next tick.
      }
    };
    refresh();
    window.addEventListener(TASKS_CHANGED_EVENT, refresh);

    // `sync` (every 60s) doubles as the poll cadence; there is no separate
    // client interval. Only a real
    // `change` revalidates the page's loaders: a `sync` carries no signal, and
    // re-running every open page's loader once a minute per client was most
    // of the server's steady-state load.
    // EventSource auto-reconnects, so a dropped connection self-heals.
    const es = new EventSource("/api/notifications/stream", {
      withCredentials: true,
    });
    const onChange = () => {
      void refresh();
      revalidateRef.current();
    };
    const onSync = () => void refresh();
    es.addEventListener("change", onChange);
    es.addEventListener("sync", onSync);

    return () => {
      cancelled = true;
      window.removeEventListener(TASKS_CHANGED_EVENT, refresh);
      es.close();
    };
  }, []);
  return state;
}

// Open-task count for the sidebar Tasks indicator. Always renders a number
// (0 when nothing is pending), so callers can show "Tasks 0".
export function useOpenTaskCount(): number {
  return usePolledCounts().taskCount;
}

// Open-task list for the sidebar Tasks group — one entry per todo, each
// linking to that todo's own target.
export function useOpenTasks(): OpenTask[] {
  return usePolledCounts().tasks;
}

// Everything the bell's attention panel renders: the open tasks, the
// notification feed behind them and assigned project work, from a single poll.
export function useAttentionFeed(): {
  tasks: OpenTask[];
  items: AttentionNotification[];
  projectTasks: ProjectWorkItem[];
  totals: FeedTotals;
} {
  const { tasks, items, projectTasks, generalTaskCount, projectTaskCount } = usePolledCounts();
  return {
    tasks,
    items,
    projectTasks,
    totals: { generalTasks: generalTaskCount, projectTasks: projectTaskCount },
  };
}

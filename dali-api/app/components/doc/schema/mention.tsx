// Mention inline content: chip renderer + "@" suggestion items backed by the
// real member-search endpoint. Port of app/components/editor/mention.tsx —
// the stored shape {id, label: handle} is 1:1 with the TipTap node attrs
// (extractMentionUserIds and the PM→BlockNote mapper depend on it).
//
// Page mentions (pageMention node) are a separate spec with stored shape
// {pageId, label: title snapshot}. A separate node type means the server
// walkers can distinguish user vs page mentions without inspecting props, and
// existing persisted "mention" nodes are fully backward-compatible.

import { createReactInlineContentSpec } from "@blocknote/react";
import type { DefaultReactSuggestionItem } from "@blocknote/react";
// Type-only: erased at runtime, so no module cycle with build.ts (which
// imports MentionSpec as a value).
import type { DocEditorInstance } from "./build";
import { mentionConfig, pageMentionConfig, taskMentionConfig } from "./configs";
import {
  cachedPageSearch,
  cachedUserSearch,
  type MentionPage,
  type MentionSearch,
  type MentionUser,
} from "~/lib/mention-search";
import { MentionHoverCard } from "./MentionHoverCard";
import { Tooltip } from "~/components/ui/floating";
import { StatusDot } from "~/projects/progress/PropertyChip";
import { taskMentionHoverContent, useTaskMentionCard } from "./TaskMentionHoverCard";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

export type { MentionUser, MentionPage } from "~/lib/mention-search";
export {
  mentionUserCache,
  mentionPageCache,
  searchMentionableUsers,
  searchMentionablePages,
} from "~/lib/mention-search";

// Same chip styling as the legacy MENTION_CLASS.
const MENTION_CLASS =
  "rounded-md bg-os-accent-ink/15 px-1 py-0.5 font-medium text-os-accent-ink";

// Page mention chip: muted blue tint to visually distinguish from @user coral
// mentions. Click navigates to the page (window.location so it works inside
// the contenteditable tree in both editable and read-only contexts).
const PAGE_MENTION_CLASS =
  "rounded-md bg-primary/10 px-1 py-0.5 font-medium text-primary cursor-pointer hover:bg-primary/20";

// Task mention chip: same shape as the page-mention chip, teal-tinted so it
// reads as a third distinct mention family (coral @user, blue page, teal
// task) and carries a small status dot (StatusDot).
const TASK_MENTION_CLASS =
  "inline-flex items-center gap-1 rounded-md bg-os-accent-ink/10 px-1 py-0.5 font-medium text-os-accent-ink cursor-pointer hover:bg-os-accent-ink/20";

// ─── Live page-title resolution ──────────────────────────────────────────────
//
// The stored `label` prop is a snapshot taken at insertion time. Pages can be
// renamed after insertion. This context resolves pageIds → current titles from
// the server and caches results so all chips in a document share one request.
//
// Design:
//  - PageMentionTitleProvider collects pageIds registered by rendered chips
//    and fires ONE batched fetch after a short debounce (16 ms — next frame).
//  - Already-resolved ids are served from the cache without a new request.
//  - While loading or if the server omits an id (archived/no-access), the chip
//    falls back to its stored `label` — never blank, never an error.
//  - The context default is a no-op hook that returns the fallback, so chips
//    render fine in any tree that doesn't mount the provider.

type TitleCache = Record<string, string>;

interface PageMentionTitleCtx {
  // Register a pageId for resolution; returns the current resolved title or
  // undefined if not yet resolved (caller falls back to stored label).
  register: (pageId: string) => string | undefined;
  // Resolved title cache (stable reference changes trigger re-renders).
  cache: TitleCache;
}

const noop = () => undefined;
const defaultCtx: PageMentionTitleCtx = { register: noop, cache: {} };

const PageMentionTitleContext = createContext<PageMentionTitleCtx>(defaultCtx);

/** Mount once near the doc editor root to enable live page-title resolution. */
export function PageMentionTitleProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  // Resolved title cache; state so updates cause chip re-renders.
  const [cache, setCache] = useState<TitleCache>({});

  // Pending ids queued since the last flush.
  const pendingRef = useRef<Set<string>>(new Set());
  // Ids already fetched (resolved or confirmed absent) — skip re-fetching.
  const fetchedRef = useRef<Set<string>>(new Set());
  // Debounce timer handle.
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(async () => {
    timerRef.current = null;
    const pending = pendingRef.current;
    pendingRef.current = new Set();
    const toFetch = [...pending].filter((id) => !fetchedRef.current.has(id));
    if (toFetch.length === 0) return;

    // Mark as fetched before the request so concurrent flushes don't double-fetch.
    for (const id of toFetch) fetchedRef.current.add(id);

    try {
      const res = await fetch(
        `/api/mentions/pages/resolve?ids=${toFetch.map(encodeURIComponent).join(",")}`,
        { credentials: "include" },
      );
      if (!res.ok) return;
      const data = (await res.json()) as { titles?: TitleCache };
      const titles = data.titles;
      if (!titles || typeof titles !== "object") return;
      setCache((prev) => {
        // Only update state if there is new data to merge in.
        const hasNew = Object.keys(titles).some((id) => prev[id] !== titles[id]);
        return hasNew ? { ...prev, ...titles } : prev;
      });
    } catch {
      // Network errors are silenced; chips display their stored label fallback.
    }
  }, []);

  const register = useCallback(
    (pageId: string): string | undefined => {
      // If already cached, return immediately.
      // Even if absent from cache (not fetched yet OR inaccessible after fetch),
      // we still queue the id on the first encounter to ensure we tried once.
      if (!fetchedRef.current.has(pageId)) {
        pendingRef.current.add(pageId);
        // Debounce: coalesce registrations arriving in the same render pass.
        if (!timerRef.current) {
          timerRef.current = setTimeout(flush, 16);
        }
      }
      // Return undefined if not yet resolved; caller uses stored label.
      return cache[pageId];
    },
    [cache, flush],
  );

  // Clean up the debounce timer on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const ctx: PageMentionTitleCtx = { register, cache };
  return (
    <PageMentionTitleContext.Provider value={ctx}>
      {children}
    </PageMentionTitleContext.Provider>
  );
}

/**
 * Returns the live page title for `pageId`, falling back to `fallbackLabel`
 * while loading or when the page is inaccessible/archived. Safe to call
 * outside a `PageMentionTitleProvider` (returns fallbackLabel in that case).
 */
function usePageMentionTitle(pageId: string, fallbackLabel: string): string {
  const ctx = useContext(PageMentionTitleContext);
  const resolved = ctx.register(pageId);
  return resolved ?? fallbackLabel;
}

// ─── Specs ───────────────────────────────────────────────────────────────────

export const MentionSpec = createReactInlineContentSpec(mentionConfig, {
  render: ({ inlineContent }) => (
    <MentionHoverCard userId={inlineContent.props.id} label={inlineContent.props.label}>
      <span className={MENTION_CLASS} data-mention-id={inlineContent.props.id}>
        @{inlineContent.props.label}
      </span>
    </MentionHoverCard>
  ),
});

export const PageMentionHrefContext = createContext<(pageId: string) => string>((pageId) => `/documents/${pageId}`);

function PageMentionChip({ pageId, storedLabel }: { pageId: string; storedLabel: string }) {
  const label = usePageMentionTitle(pageId, storedLabel);
  const hrefFor = useContext(PageMentionHrefContext);
  return (
    <span
      className={PAGE_MENTION_CLASS}
      data-page-mention-id={pageId}
      onClick={(e) => {
        e.preventDefault();
        if (pageId) window.location.href = hrefFor(pageId);
      }}
      title={`Open page: ${label}`}
    >
      📄 {label}
    </span>
  );
}

export const PageMentionSpec = createReactInlineContentSpec(pageMentionConfig, {
  render: ({ inlineContent }) => (
    <PageMentionChip pageId={inlineContent.props.pageId} storedLabel={inlineContent.props.label || "Untitled"} />
  ),
});

function TaskMentionChip({ taskId, projectId, label }: { taskId: string; projectId: string; label: string }) {
  const task = useTaskMentionCard(taskId);
  const status = task === "loading" || !task ? null : task.status;
  return (
    <Tooltip variant="rich" content={taskMentionHoverContent(task, label)}>
      <span
        className={TASK_MENTION_CLASS}
        data-task-mention-id={taskId}
        onClick={(e) => {
          e.preventDefault();
          if (taskId && projectId) {
            window.location.href = `/projects/${projectId}?tab=progress&task=${taskId}`;
          }
        }}
      >
        <StatusDot status={status} size="sm" />
        {label}
      </span>
    </Tooltip>
  );
}

export const TaskMentionSpec = createReactInlineContentSpec(taskMentionConfig, {
  render: ({ inlineContent }) => (
    <TaskMentionChip
      taskId={inlineContent.props.taskId}
      projectId={inlineContent.props.projectId}
      label={inlineContent.props.label || "Untitled task"}
    />
  ),
});

/**
 * Async "@" suggestion items for SuggestionMenuController. Returns People
 * first (group: "People"), then Pages (group: "Pages"). Both are filtered
 * server-side so BlockNote's local filterSuggestionItems is skipped. Results
 * come from the session cache first; `onFresh` fires when a background
 * refresh changes what was shown.
 */
export async function getMentionMenuItems(
  editor: DocEditorInstance,
  query: string,
  searchUsers: MentionSearch<MentionUser> = cachedUserSearch,
  searchPages: MentionSearch<MentionPage> = cachedPageSearch,
  onFresh?: () => void,
): Promise<DefaultReactSuggestionItem[]> {
  const [users, pages] = await Promise.all([
    searchUsers(query, onFresh),
    searchPages(query, onFresh),
  ]);

  const userItems: DefaultReactSuggestionItem[] = users.map((user) => ({
    title: user.name,
    subtext: `@${user.handle}`,
    group: "People",
    onItemClick: () => {
      editor.insertInlineContent([
        { type: "mention", props: { id: user.id, label: user.handle } },
        " ",
      ]);
    },
  }));

  const pageItems: DefaultReactSuggestionItem[] = pages.map((page) => ({
    title: page.title || "Untitled",
    subtext: "Page",
    group: "Pages",
    onItemClick: () => {
      editor.insertInlineContent([
        {
          type: "pageMention",
          props: { pageId: page.id, label: page.title || "Untitled" },
        },
        " ",
      ]);
    },
  }));

  return [...userItems, ...pageItems];
}

// SuggestionMenuController refetches whenever getItems changes identity, so an
// inline arrow refetches on every host render while the menu is open. The
// identity changes deliberately (via `rev`) when a background refresh brings
// results different from the cached ones the menu is showing.
export function useMentionMenuItems(
  editor: DocEditorInstance,
  searchPages: MentionSearch<MentionPage> = cachedPageSearch,
): (query: string) => Promise<DefaultReactSuggestionItem[]> {
  const [rev, setRev] = useState(0);
  const onFresh = useCallback(() => setRev((r) => r + 1), []);
  return useCallback(
    (query: string) => getMentionMenuItems(editor, query, cachedUserSearch, searchPages, onFresh),
    [editor, searchPages, onFresh, rev],
  );
}

// DaliThreadStore — BlockNote ThreadStore backed by the app's existing
// Postgres DocComment table via /api/comments and /api/comments/:id.
//
// Body format decision: BlockNote's CommentBody is an array of blocks (any[]).
// We send two fields on every write:
//   body     — plain text extracted via bodyToPlainText (search / notify previews)
//   bodyJson — BodySegment[] derived via blockBodyToSegments (rich rendering +
//              @mention notifications via userId, not handle string)
//
// Thread ↔ DocComment mapping:
//   - A BlockNote "thread" maps to a root DocComment (parentId = null).
//   - BlockNote "comments" in a thread = the root DocComment + all its replies.
//   - thread.id = root DocComment.id
//   - Comments have no open/resolved state: BlockNote's ThreadData.resolved is
//     pinned to false and the resolve actions are denied by the auth class, so
//     every thread reads as one ongoing conversation.
//   - Inline marks use anchor = { kind: "blocknote" } in the Postgres Json
//     anchor column — no schema change, just a distinct marker so the rail can
//     label/filter them and the old Yjs-position anchor path stays untouched.
//
// Refresh strategy: local in-memory Map is the source of truth for React
// (subscribe/getThreads). Mutations call fetch then trigger a full refetch so
// the map stays consistent with the server. Optional 30-second polling keeps
// presence of other users' comments live without a realtime channel.

import {
  ThreadStore,
  ThreadStoreAuth,
  type ThreadData,
  type CommentData,
  type CommentBody,
  type CommentReactionData,
} from "@blocknote/core/comments";
import type { CommentMeta, CommentReactionInfo } from "./comment-reactions";
import { segmentsToPlainText, type BodySegment } from "~/lib/comment-body";
import { anchorElementId, anchorSlideId, type SlideScope } from "~/lib/slide-comments";
import { subscribeCommentNudges } from "./comment-nudges";

// Marker stored in DocComment.anchor to distinguish inline BlockNote threads
// from legacy Yjs-position anchors and doc-level threads.
export const BLOCKNOTE_ANCHOR = { kind: "blocknote" } as const;

// ── Type for the raw shape the /api/comments loader returns ─────────────────

interface ApiReaction {
  userId: string;
  emoji: string;
  createdAt: string;
  name?: string;
  imageUrl?: string | null;
}

interface ApiComment {
  id: string;
  parentId: string | null;
  author: string;
  authorId: string;
  authorPhotoUrl?: string | null;
  body: string; // JSON-stringified CommentBody OR plain text for legacy rows
  bodyJson?: BodySegment[] | null;
  anchor: { kind?: string; from?: string; to?: string; slideId?: string; elementId?: string } | null;
  createdAt: string;
  reactions?: ApiReaction[];
}

// ── Body serialisation helpers ───────────────────────────────────────────────

/** The plain text of a comment, with mentions as "@handle". */
export function bodyToPlainText(body: CommentBody): string {
  return segmentsToPlainText(blockBodyToSegments(body)).trim();
}

/** The editor body for stored segments. */
export function segmentsToBlockBody(segments: BodySegment[]): CommentBody {
  return [
    {
      type: "paragraph",
      content: segments.map((s) =>
        s.type === "mention"
          ? { type: "mention", props: { id: s.userId, label: s.label } }
          : { type: "text", text: s.text, styles: {} },
      ),
    },
  ];
}

/**
 * Convert a BlockNote CommentBody (block array) into a flat BodySegment array
 * for storage in DocComment.bodyJson.
 *
 * BlockNote mention nodes have the shape:
 *   { type: "mention", props: { id: userId, label: handle } }
 *
 * All other inline content is collapsed to text segments. The result is a
 * flat sequence — no block structure — suitable for single-line rendering in
 * comment cards.
 */
export function blockBodyToSegments(body: CommentBody): BodySegment[] {
  const segments: BodySegment[] = [];

  type InlineNode = {
    type?: string;
    text?: string;
    props?: { id?: string; label?: string };
    content?: InlineNode[];
  };
  type BlockNode = {
    type?: string;
    content?: InlineNode[];
    children?: BlockNode[];
  };

  const walkInline = (node: InlineNode) => {
    if (node.type === "mention") {
      const userId = node.props?.id;
      const label = node.props?.label ?? "";
      if (userId) {
        segments.push({ type: "mention", userId, label });
        return;
      }
    }
    if (typeof node.text === "string" && node.text) {
      // Merge consecutive text runs.
      const last = segments[segments.length - 1];
      if (last?.type === "text") {
        last.text += node.text;
      } else {
        segments.push({ type: "text", text: node.text });
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) walkInline(child);
    }
  };

  const walkBlock = (block: BlockNode, index: number) => {
    if (Array.isArray(block.content)) {
      // Separate blocks with a newline (except before the first block).
      if (index > 0) {
        const last = segments[segments.length - 1];
        if (last?.type === "text") {
          last.text += "\n";
        } else {
          segments.push({ type: "text", text: "\n" });
        }
      }
      for (const inline of block.content) walkInline(inline);
    }
    for (const child of block.children ?? []) walkBlock(child, index);
  };

  if (Array.isArray(body)) {
    (body as BlockNode[]).forEach((block, i) => walkBlock(block, i));
  }

  // Trim trailing whitespace/newlines from the last text segment.
  const last = segments[segments.length - 1];
  if (last?.type === "text") {
    last.text = last.text.trimEnd();
    if (!last.text) segments.pop();
  }

  return segments;
}

/** Serialize CommentBody for storage. */
export function serializeBody(body: CommentBody): string {
  try {
    return JSON.stringify(body);
  } catch {
    return String(body ?? "");
  }
}

/** Deserialize stored body back into CommentBody. Falls back to a single
 * paragraph block so legacy plain-text entries remain renderable. */
export function deserializeBody(stored: string): CommentBody {
  try {
    const parsed = JSON.parse(stored);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // fall through
  }
  // Legacy plain text → wrap in a paragraph block BlockNote can render.
  return [{ type: "paragraph", content: [{ type: "text", text: stored }] }];
}

// ── DocComment → BlockNote shape mapping ────────────────────────────────────

/**
 * Group flat reaction rows into the CommentReactionData[] shape BlockNote expects:
 * one entry per emoji with the userIds array and the earliest createdAt.
 */
export function groupReactions(rows: ApiReaction[]): CommentReactionData[] {
  const map = new Map<string, { userIds: string[]; createdAt: Date }>();
  for (const r of rows) {
    const entry = map.get(r.emoji);
    const ts = new Date(r.createdAt);
    if (entry) {
      entry.userIds.push(r.userId);
      if (ts < entry.createdAt) entry.createdAt = ts;
    } else {
      map.set(r.emoji, { userIds: [r.userId], createdAt: ts });
    }
  }
  return Array.from(map.entries()).map(([emoji, { userIds, createdAt }]) => ({
    emoji,
    createdAt,
    userIds,
  }));
}

function reactionInfo(rows: ApiReaction[]): Record<string, CommentReactionInfo> {
  const info: Record<string, CommentReactionInfo> = {};
  for (const r of rows) {
    const entry = (info[r.emoji] ??= { names: {} });
    if (r.name) entry.names[r.userId] = r.name;
    if (r.imageUrl !== undefined) entry.imageUrl = r.imageUrl;
  }
  return info;
}

function toCommentData(c: ApiComment): CommentData {
  return {
    type: "comment",
    id: c.id,
    userId: c.authorId,
    createdAt: new Date(c.createdAt),
    updatedAt: new Date(c.createdAt), // DocComment has no updatedAt; createdAt is the best proxy
    reactions: groupReactions(c.reactions ?? []),
    metadata: {
      author: c.author,
      authorPhotoUrl: c.authorPhotoUrl ?? null,
      reactionInfo: reactionInfo(c.reactions ?? []),
    } satisfies CommentMeta,
    body: c.bodyJson?.length ? segmentsToBlockBody(c.bodyJson) : deserializeBody(c.body),
  };
}

/** Convert flat ApiComment[] into a Map<threadId, ThreadData>.
 * Only inline BlockNote threads (anchor.kind === "blocknote") are included;
 * doc-level and legacy Yjs-anchor threads stay in the CommentsRail. */
export function apiCommentsToThreadMap(
  comments: ApiComment[],
  scope?: SlideScope,
): Map<string, ThreadData> {
  const roots = comments.filter(
    (c) =>
      c.parentId === null &&
      (c.anchor as { kind?: string } | null)?.kind === "blocknote" &&
      anchorSlideId(c.anchor) === (scope?.slideId ?? null) &&
      anchorElementId(c.anchor) === (scope?.elementId ?? null),
  );
  const repliesByRoot = new Map<string, ApiComment[]>();
  for (const c of comments) {
    if (c.parentId) {
      const list = repliesByRoot.get(c.parentId) ?? [];
      list.push(c);
      repliesByRoot.set(c.parentId, list);
    }
  }

  const map = new Map<string, ThreadData>();
  for (const root of roots) {
    const replies = repliesByRoot.get(root.id) ?? [];
    const allComments: CommentData[] = [root, ...replies].map(toCommentData);
    const thread: ThreadData = {
      type: "thread",
      id: root.id,
      createdAt: new Date(root.createdAt),
      updatedAt: new Date(
        replies.length > 0 ? replies[replies.length - 1].createdAt : root.createdAt,
      ),
      comments: allComments,
      resolved: false,
      metadata: {},
    };
    map.set(root.id, thread);
  }
  return map;
}

// ── DaliThreadStoreAuth — moderation gated, reactions allowed ───────────────
//
// Deleting someone else's comment (or a whole thread) is the editor role's
// (canEdit || Core). Resolving is denied outright — a comment has no resolved
// state to move it into, so BlockNote never offers the action.
// Reactions are open to anyone with comment access (same as canAddComment).
// canDeleteReaction is limited to the current user's own reactions.

export class DaliThreadStoreAuth extends ThreadStoreAuth {
  constructor(
    private userId: string,
    private role: "comment" | "editor",
  ) {
    super();
  }

  setViewer(userId: string, role: "comment" | "editor") {
    this.userId = userId;
    this.role = role;
  }

  canCreateThread(): boolean { return true; }
  canAddComment(_thread: ThreadData): boolean { return true; }
  canUpdateComment(comment: CommentData): boolean { return comment.userId === this.userId; }
  canDeleteComment(comment: CommentData): boolean {
    return comment.userId === this.userId || this.role === "editor";
  }
  canDeleteThread(_thread: ThreadData): boolean { return this.role === "editor"; }
  canResolveThread(_thread: ThreadData): boolean { return false; }
  canUnresolveThread(_thread: ThreadData): boolean { return false; }

  // Any viewer with comment access can add a reaction.
  canAddReaction(_comment: CommentData, _emoji?: string): boolean { return true; }
  // Only the user can remove their own reaction (server enforces; client gates UI).
  canDeleteReaction(comment: CommentData, emoji?: string): boolean {
    if (!emoji) return false;
    return comment.reactions.some(
      (r) => r.emoji === emoji && r.userIds.includes(this.userId),
    );
  }
}

// ── DaliThreadStore ──────────────────────────────────────────────────────────

export interface DaliThreadStoreConfig {
  /** The page / document id — maps to DocComment.targetId. */
  pageId: string;
  /** Whether the viewer can post new comments. */
  canComment: boolean;
  /** Whether the viewer may delete other people's comments and whole threads
   *  (the editor role: canEdit || Core). */
  canModerate: boolean;
  /** Viewer's user id. */
  currentUserId: string;
  /** Polling interval in ms. 0 = off. Default: off when EventSource exists, 30 000 otherwise. */
  pollIntervalMs?: number;
  /** A slide text box: the store lists and writes only threads anchored to it. */
  scope?: SlideScope;
}

const FALLBACK_POLL_MS = 30_000;
const REOPEN_BASE_MS = 5_000;
const REOPEN_MAX_MS = 300_000;

export class DaliThreadStore extends ThreadStore {
  private readonly pageId: string;
  private readonly scope: SlideScope | undefined;
  private unsubscribeNudges: (() => void) | null = null;
  private readonly pollIntervalMs: number | undefined;
  private threads: Map<string, ThreadData> = new Map();
  private listeners: Set<(threads: Map<string, ThreadData>) => void> = new Set();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private didMount = false;
  private fetchError: string | null = null;
  // SSE nudge stream: one EventSource per store, opened when the first
  // subscriber arrives and closed when the last subscriber leaves.
  private eventSource: EventSource | null = null;
  private reopenTimer: ReturnType<typeof setTimeout> | null = null;
  private reopenAttempts = 0;
  // Debounce timer: collapse comment bursts (e.g. create + set-anchor) into
  // a single refetch 300ms after the last nudge.
  private nudgeTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly viewer: DaliThreadStoreAuth;
  viewerId: string;

  constructor(config: DaliThreadStoreConfig) {
    const viewer = new DaliThreadStoreAuth(config.currentUserId, config.canModerate ? "editor" : "comment");
    super(viewer);
    this.viewer = viewer;
    this.viewerId = config.currentUserId;
    this.pageId = config.pageId;
    this.scope = config.scope;
    this.pollIntervalMs = config.pollIntervalMs;
  }

  setViewer(currentUserId: string, canModerate: boolean) {
    this.viewerId = currentUserId;
    this.viewer.setViewer(currentUserId, canModerate ? "editor" : "comment");
  }

  // ── Read interface ──────────────────────────────────────────────────────

  getThread(threadId: string): ThreadData {
    const t = this.threads.get(threadId);
    if (!t) throw new Error(`Thread ${threadId} not found`);
    return t;
  }

  getThreads(): Map<string, ThreadData> {
    return this.threads;
  }

  subscribe(cb: (threads: Map<string, ThreadData>) => void): () => void {
    this.listeners.add(cb);

    // First subscriber: boot the fetch + optional polling + SSE nudge stream.
    if (!this.didMount) {
      this.didMount = true;
      void this.refetch();
      const pollMs =
        this.pollIntervalMs ?? (typeof EventSource === "undefined" ? FALLBACK_POLL_MS : 0);
      if (pollMs > 0) this.startPolling(pollMs);
      this.openStream();
    }

    return () => {
      this.listeners.delete(cb);
      if (this.listeners.size === 0) {
        this.stopPolling();
        if (this.nudgeTimer !== null) {
          clearTimeout(this.nudgeTimer);
          this.nudgeTimer = null;
        }
        this.closeStream();
        this.didMount = false;
      }
    };
  }

  private startPolling(ms: number): void {
    if (this.pollTimer === null) {
      this.pollTimer = setInterval(() => void this.refetch(), ms);
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  // ── SSE nudge stream ────────────────────────────────────────────────────

  private openStream(): void {
    // Browser-only: EventSource is not available in SSR / server-side Prisma
    // import paths. The full-stack SSR app may import this module server-side.
    if (typeof EventSource === "undefined") return;
    if (this.scope) {
      this.unsubscribeNudges = subscribeCommentNudges(this.pageId, () => {
        if (this.nudgeTimer !== null) clearTimeout(this.nudgeTimer);
        this.nudgeTimer = setTimeout(() => {
          this.nudgeTimer = null;
          void this.refetch();
        }, 300);
      });
      return;
    }
    const url = `/api/comments/${encodeURIComponent(this.pageId)}/stream`;
    const es = new EventSource(url, { withCredentials: true });
    this.eventSource = es;

    const scheduleRefetch = () => {
      // Debounce: collapse rapid sequences (create → set-anchor) into one
      // refetch 300ms after the last nudge arrives.
      if (this.nudgeTimer !== null) clearTimeout(this.nudgeTimer);
      this.nudgeTimer = setTimeout(() => {
        this.nudgeTimer = null;
        void this.refetch();
      }, 300);
    };

    es.addEventListener("change", scheduleRefetch);
    es.addEventListener("sync", scheduleRefetch);
    es.onopen = () => {
      if (this.reopenAttempts === 0) return;
      this.reopenAttempts = 0;
      if (!this.pollIntervalMs) this.stopPolling();
      void this.refetch();
    };
    // EventSource retries network drops itself, but a non-200 such as a 502
    // during a deploy closes it for good.
    es.onerror = () => {
      if (es.readyState !== EventSource.CLOSED || this.eventSource !== es) return;
      this.closeStream();
      if (this.pollIntervalMs !== 0) this.startPolling(FALLBACK_POLL_MS);
      this.scheduleReopen();
    };
  }

  // Jittered so every doc that lost its stream in a deploy doesn't reconnect at once.
  private scheduleReopen(): void {
    const ceiling = Math.min(REOPEN_MAX_MS, REOPEN_BASE_MS * 2 ** this.reopenAttempts);
    this.reopenAttempts += 1;
    this.reopenTimer = setTimeout(() => {
      this.reopenTimer = null;
      this.openStream();
    }, ceiling * (0.5 + Math.random() / 2));
  }

  private closeStream(): void {
    this.unsubscribeNudges?.();
    this.unsubscribeNudges = null;
    if (this.reopenTimer !== null) {
      clearTimeout(this.reopenTimer);
      this.reopenTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
  }

  /** Last fetch error, mapped to user-friendly language. Null if none. */
  getError(): string | null {
    return this.fetchError;
  }

  private threadAnchor(): object {
    return this.scope ? { ...BLOCKNOTE_ANCHOR, slideId: this.scope.slideId, elementId: this.scope.elementId } : BLOCKNOTE_ANCHOR;
  }

  // ── Write interface ─────────────────────────────────────────────────────

  // We implement addThreadToDocument to let BlockNote call us after the mark
  // is placed so we can set anchor = BLOCKNOTE_ANCHOR on the server row. The
  // threadId is the DocComment.id we already created in createThread.
  async addThreadToDocument(options: {
    threadId: string;
    selection: { head: number; anchor: number };
    editor: unknown;
  }): Promise<void> {
    // Insert the ProseMirror comment mark at the saved selection range. BlockNote
    // calls addThreadToDocument INSTEAD of inserting the mark itself when this
    // method is defined, so we must dispatch the mark transaction here.
    //
    // The selection has been cleared by the time the async createThread network
    // call resolves, so we use the saved anchor/head positions from options.selection
    // and restore + apply via a TipTap chain (flows through the Yjs sync layer).
    const bnEditor = options.editor as {
      _tiptapEditor?: {
        state?: { schema?: { marks?: Record<string, { create: (attrs: object) => unknown } > } };
        view?: { dispatch?: (tr: unknown) => void; state?: { tr?: unknown } };
      };
    };
    const tiptap = bnEditor._tiptapEditor;
    if (tiptap) {
      const sel = options.selection as { anchor: number; head: number };
      const from = Math.min(sel.anchor, sel.head);
      const to = Math.max(sel.anchor, sel.head);
      if (from < to) {
        (tiptap as { chain?: () => { setTextSelection: (r: { from: number; to: number }) => { setMark: (name: string, attrs: object) => { run: () => void } } } }).chain?.()
          .setTextSelection({ from, to })
          .setMark("comment", { orphan: false, threadId: options.threadId })
          .run();
      }
    }

    // Patch the DocComment's anchor to BLOCKNOTE_ANCHOR so the rail and this
    // store can distinguish it from doc-level and legacy Yjs threads.
    await fetch(`/api/comments/${options.threadId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "set-anchor", anchor: this.threadAnchor() }),
    });
    await this.refetch();
  }

  async createThread(options: {
    initialComment: { body: CommentBody; metadata?: unknown };
    metadata?: unknown;
  }): Promise<ThreadData> {
    const bodyText = bodyToPlainText(options.initialComment.body);
    const bodyJson = blockBodyToSegments(options.initialComment.body);
    const res = await fetch("/api/comments", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "doc",
        targetId: this.pageId,
        body: bodyText,
        bodyJson,
        parentId: null,
        // Unscoped: set by addThreadToDocument after the mark is placed.
        // Scoped: sent now so the first notification already knows its slide.
        anchor: this.scope ? this.threadAnchor() : null,
      }),
    });
    if (!res.ok) throw new Error(`createThread failed: ${res.status}`);
    const { id } = (await res.json()) as { id: string };
    await this.refetch();
    const thread = this.threads.get(id);
    if (!thread) {
      // Build a synthetic thread so the caller gets a valid ThreadData back
      // even if refetch races.
      const now = new Date();
      const commentData: CommentData = {
        type: "comment",
        id,
        userId: "",
        createdAt: now,
        updatedAt: now,
        reactions: [],
        metadata: {},
        body: options.initialComment.body,
      };
      return {
        type: "thread",
        id,
        createdAt: now,
        updatedAt: now,
        comments: [commentData],
        resolved: false,
        metadata: {},
      };
    }
    return thread;
  }

  async addComment(options: {
    comment: { body: CommentBody; metadata?: unknown };
    threadId: string;
  }): Promise<CommentData> {
    const bodyText = bodyToPlainText(options.comment.body);
    const bodyJson = blockBodyToSegments(options.comment.body);
    const res = await fetch("/api/comments", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "doc",
        targetId: this.pageId,
        body: bodyText,
        bodyJson,
        parentId: options.threadId,
        anchor: null,
      }),
    });
    if (!res.ok) throw new Error(`addComment failed: ${res.status}`);
    const { id } = (await res.json()) as { id: string };
    await this.refetch();
    const thread = this.threads.get(options.threadId);
    const comment = thread?.comments.find((c) => c.id === id);
    if (!comment) {
      const now = new Date();
      return {
        type: "comment",
        id,
        userId: "",
        createdAt: now,
        updatedAt: now,
        reactions: [],
        metadata: {},
        body: options.comment.body,
      };
    }
    return comment;
  }

  async updateComment(options: {
    comment: { body: CommentBody; metadata?: unknown };
    threadId: string;
    commentId: string;
  }): Promise<void> {
    // Sends both plain-text body (for previews/search) and bodyJson (for rich
    // rendering + re-notifying newly mentioned users on edit).
    const bodyText = bodyToPlainText(options.comment.body);
    const bodyJson = blockBodyToSegments(options.comment.body);
    const res = await fetch(`/api/comments/${options.commentId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "edit", body: bodyText, bodyJson }),
    });
    if (!res.ok) throw new Error(`updateComment failed: ${res.status}`);
    await this.refetch();
  }

  async deleteComment(options: {
    threadId: string;
    commentId: string;
  }): Promise<void> {
    const res = await fetch(`/api/comments/${options.commentId}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!res.ok) throw new Error(`deleteComment failed: ${res.status}`);
    await this.refetch();
  }

  async deleteThread(options: { threadId: string }): Promise<void> {
    // Deleting the root comment cascades replies (see schema).
    // The CommentsExtension's subscribe callback detects the thread is gone and
    // marks the orphan attribute on the ProseMirror mark automatically.
    const res = await fetch(`/api/comments/${options.threadId}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!res.ok) throw new Error(`deleteThread failed: ${res.status}`);
    await this.refetch();
  }

  // ThreadStore declares these; there is no resolved state to move a thread
  // into, and the auth class denies both, so reaching either is a bug rather
  // than a user action.
  async resolveThread(): Promise<void> {
    throw new Error("Comments have no resolved state");
  }

  async unresolveThread(): Promise<void> {
    throw new Error("Comments have no resolved state");
  }

  async addReaction(options: {
    threadId: string;
    commentId: string;
    emoji: string;
  }): Promise<void> {
    const res = await fetch(`/api/comments/${options.commentId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "react", emoji: options.emoji }),
    });
    if (!res.ok) throw new Error(`addReaction failed: ${res.status}`);
    await this.refetch();
  }

  async deleteReaction(options: {
    threadId: string;
    commentId: string;
    emoji: string;
  }): Promise<void> {
    const res = await fetch(`/api/comments/${options.commentId}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "unreact", emoji: options.emoji }),
    });
    if (!res.ok) throw new Error(`deleteReaction failed: ${res.status}`);
    await this.refetch();
  }

  // ── Internal ────────────────────────────────────────────────────────────

  async refetch(): Promise<void> {
    try {
      const res = await fetch(
        `/api/comments?targetType=doc&targetId=${encodeURIComponent(this.pageId)}`,
        { credentials: "include" },
      );
      if (!res.ok) {
        this.fetchError =
          res.status === 403
            ? "You don't have access to comments here."
            : `Failed to load comments (${res.status}).`;
        return;
      }
      this.fetchError = null;
      const { comments } = (await res.json()) as { comments: ApiComment[] };
      this.threads = apiCommentsToThreadMap(comments, this.scope);
      for (const cb of this.listeners) {
        cb(this.threads);
      }
    } catch {
      // Network errors during polling are not fatal.
    }
  }
}

// ── Module-level store registry ──────────────────────────────────────────────
//
// One DaliThreadStore per pageId is shared between:
//   - DocEditorImpl (drives CommentsExtension + ThreadsSidebar)
//   - useDocThreadCounts (bubble count on the Comments button)
//   - DocCommentsPanel (doc-level comment list)
//
// All three must see the same in-memory thread map so that mutations from the
// editor (create/add/delete) update the count immediately instead of waiting
// for the next 30-second poll.  The registry lazily creates a store on first
// access and cleans up when all subscribers unsubscribe.

const _storeRegistry = new Map<string, DaliThreadStore>();

/** The shared DaliThreadStore for `pageId`; a call with a config sets the viewer on it. */
export function getOrCreateStore(
  pageId: string,
  config?: Omit<DaliThreadStoreConfig, "pageId">,
): DaliThreadStore {
  const key = config?.scope ? `${pageId}#${config.scope.slideId}#${config.scope.elementId}` : pageId;
  let store = _storeRegistry.get(key);
  if (!store) {
    store = new DaliThreadStore({
      pageId,
      scope: config?.scope,
      currentUserId: config?.currentUserId ?? "",
      canComment: config?.canComment ?? false,
      canModerate: config?.canModerate ?? false,
      pollIntervalMs: config?.pollIntervalMs,
    });
    _storeRegistry.set(key, store);
  } else if (config) {
    store.setViewer(config.currentUserId, config.canModerate);
  }
  return store;
}

// ── User resolver ────────────────────────────────────────────────────────────
//
// W3 provides GET /api/users/resolve?ids=a,b,c → {users:[{id,name,photoUrl?}]}.
// We call it for any ids not already known from thread comment metadata, then
// cache in a module-level Map so repeated calls are cheap (page reload clears).

const resolvedUserCache = new Map<string, { username: string; avatarUrl: string }>();

export async function resolveDocUsers(
  userIds: string[],
  store: DaliThreadStore,
): Promise<{ id: string; username: string; avatarUrl: string }[]> {
  // Seed cache from thread metadata (already fetched, no extra round-trip).
  for (const thread of store.getThreads().values()) {
    for (const comment of thread.comments) {
      if (!resolvedUserCache.has(comment.userId) && comment.metadata) {
        const meta = comment.metadata as { author?: string; authorPhotoUrl?: string | null };
        resolvedUserCache.set(comment.userId, {
          username: meta.author ?? comment.userId,
          avatarUrl: meta.authorPhotoUrl ?? "",
        });
      }
    }
  }

  const missing = userIds.filter((id) => !resolvedUserCache.has(id));
  if (missing.length > 0) {
    try {
      const res = await fetch(
        `/api/users/resolve?ids=${encodeURIComponent(missing.join(","))}`,
        { credentials: "include" },
      );
      if (res.ok) {
        const { users } = (await res.json()) as {
          users: { id: string; name: string; photoUrl?: string | null }[];
        };
        for (const u of users) {
          resolvedUserCache.set(u.id, { username: u.name, avatarUrl: u.photoUrl ?? "" });
        }
      }
    } catch {
      // If the resolve endpoint isn't available yet, degrade gracefully:
      // known users still render; unknown get bare initials.
    }
  }

  return userIds.flatMap((id) => {
    const known = resolvedUserCache.get(id);
    return known ? [{ id, ...known }] : [];
  });
}

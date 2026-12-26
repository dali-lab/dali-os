import { relativeTime } from "~/lib/relative-time";
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { useDialog } from "~/components/ui/dialog";
import { CommentComposer } from "~/components/collab/CommentComposer";
import { type BodySegment, segmentsToPlainText } from "~/lib/comment-body";
import { RichCommentBody } from "~/components/doc/comments/RichCommentBody";

export type Comment = {
  id: string;
  parentId: string | null;
  author: string;
  authorId: string;
  authorPhotoUrl?: string | null;
  body: string;
  bodyJson?: BodySegment[] | null;
  anchor: { kind: "blocknote" } | null;
  createdAt: string;
  // File comments: the ProjectFileVersion current when the comment was
  // written. Null on doc comments and pre-pinning file comments.
  versionId?: string | null;
};

type Thread = { root: Comment; replies: Comment[] };

// Mutation callbacks for a single thread, handed to the host (via
// registerRefresh) so an inline popover anchored at the highlighted text can
// delete/reply without duplicating this rail's fetch + mutate logic.
export type ThreadActions = {
  remove: (id: string) => Promise<void>;
  reply: (parentId: string, body: string) => Promise<boolean>;
};

// "V2" chip on file comments — which iteration the feedback was written on.
function VersionChip({
  comment,
  versionLabels,
}: {
  comment: Comment;
  versionLabels?: Record<string, string>;
}) {
  const label = comment.versionId ? versionLabels?.[comment.versionId] : undefined;
  if (!label) return null;
  return (
    <span className="mr-1.5 rounded-md bg-muted px-1 py-0.5 font-medium text-muted-foreground">
      {label}
    </span>
  );
}

// ── Inline-thread anchor helpers ────────────────────────────────────────────

/** True when the anchor is a BlockNote inline mark {kind:"blocknote"}. */
function isBlockNoteAnchor(anchor: Comment["anchor"]): anchor is { kind: "blocknote" } {
  return (
    anchor !== null &&
    typeof anchor === "object" &&
    (anchor as { kind?: string }).kind === "blocknote"
  );
}

/** True when clicking this thread card can jump to its editor position. */
function isJumpable(root: Comment, onFocusInlineThread?: (id: string) => void): boolean {
  return isBlockNoteAnchor(root.anchor) && Boolean(onFocusInlineThread);
}

function handleJump(root: Comment, onFocusInlineThread?: (id: string) => void) {
  if (isBlockNoteAnchor(root.anchor) && onFocusInlineThread) onFocusInlineThread(root.id);
}

// Comment threads for a document or file. Doc-level (anchor === null) and
// inline (anchor !== null) comments share this rail; the host passes
// `onFocusInlineThread` for inline ones so clicking a thread scrolls the editor to it.
// The rail owns its own data fetch + mutations so it can be dropped onto any
// doc/file surface.
export function CommentsRail({
  targetType,
  targetId,
  currentUserId,
  canComment,
  // Inline-comment hooks. Provided only by the document editor.
  onFocusInlineThread,
  registerRefresh,
  focusCommentId,
  versionLabels,
  versionId,
}: {
  targetType: "doc" | "file";
  targetId: string;
  currentUserId: string;
  canComment: boolean;
  // Arriving from a comment-mention notification (?comment=<id>): scroll to and
  // flash this comment once threads load.
  focusCommentId?: string;
  // File hosts: versionId → display label ("V2"), so feedback reads against
  // the iteration it was written on.
  versionLabels?: Record<string, string>;
  // File hosts: the version currently being previewed — new comments are
  // stamped with it rather than whatever version happens to be current.
  versionId?: string | null;
  /** BlockNote inline thread jump. Called when the user clicks a thread whose
   *  anchor is {kind:"blocknote"}; scrolls to the [data-bn-thread-id] mark. */
  onFocusInlineThread?: (threadId: string) => void;
  // Lets the host trigger a refetch (e.g. after creating an inline comment
  // mark), receive the live thread list for decoration, and reuse this
  // rail's mutation logic (e.g. for an inline popover anchored at the
  // highlighted text).
  registerRefresh?: (refresh: () => void, threads: () => Comment[], actions: ThreadActions) => void;
}) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const replyDraftRef = useRef(replyDraft);
  replyDraftRef.current = replyDraft;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useDialog();
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Guards the auto-scroll so it fires once per target comment, not on every
  // refetch/re-render.
  const focusedRef = useRef<string | null>(null);

  async function refresh() {
    const res = await fetch(
      `/api/comments?targetType=${targetType}&targetId=${encodeURIComponent(targetId)}`,
      { credentials: "include" },
    );
    if (!res.ok) return;
    const b = (await res.json()) as { comments: Comment[] };
    setComments(b.comments);
    setLoaded(true);
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetType, targetId]);

  useEffect(() => {
    registerRefresh?.(
      () => void refresh(),
      () => comments,
      {
        remove: (id) => remove(id),
        reply: (parentId, body) => post(body, parentId),
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comments]);

  // Scroll to + flash the comment from a mention notification (?comment=<id>),
  // once.
  useEffect(() => {
    if (!focusCommentId || comments.length === 0) return;
    if (focusedRef.current === focusCommentId) return;
    const target = comments.find((c) => c.id === focusCommentId);
    if (!target) return; // not on this target's list
    focusedRef.current = focusCommentId;
    // Let the render commit before scrolling.
    setTimeout(() => {
      const el = containerRef.current?.querySelector<HTMLElement>(
        `[data-comment-id="${focusCommentId}"]`,
      );
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("mention-flash");
      setTimeout(() => el.classList.remove("mention-flash"), 2600);
    }, 80);
  }, [focusCommentId, comments]);

  async function post(
    bodyOrSegments: string | BodySegment[],
    parentId: string | null,
  ) {
    setBusy(true);
    setError(null);
    // Accept both the legacy string form (used by registerRefresh callers) and
    // the new segment array form (from CommentComposer's onSubmit callback).
    const isSegments = Array.isArray(bodyOrSegments);
    const plainBody = isSegments ? segmentsToPlainText(bodyOrSegments) : bodyOrSegments;
    const bodyJson = isSegments ? bodyOrSegments : undefined;
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          targetId,
          body: plainBody,
          ...(bodyJson !== undefined ? { bodyJson } : {}),
          parentId,
          versionId,
        }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error ?? "Failed to comment");
      }
      await refresh();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const ok = await dialog.confirm({
      title: "Delete this comment?",
      description: "Its replies go with it, for everyone. This can't be undone.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/comments/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error ?? "Failed");
      }
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  const roots = comments.filter((c) => c.parentId === null);
  const threads: Thread[] = roots.map((root) => ({
    root,
    replies: comments.filter((c) => c.parentId === root.id),
  }));

  return (
    <div ref={containerRef} className="flex flex-col gap-2 text-sm">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-medium text-muted-foreground">Comments</h3>
        {threads.length > 0 && (
          <span className="text-xs text-muted-foreground">{threads.length}</span>
        )}
      </div>

      {error && <div className="text-xs text-destructive">{error}</div>}

      {canComment && (
        <div className="flex flex-col gap-1">
          <CommentComposer
            currentUserId={currentUserId}
            value={draft}
            onChange={setDraft}
            busy={busy}
            onSubmit={async (segments) => {
              if (await post(segments, null)) setDraft((now) => (now === draft ? "" : now));
            }}
          />
        </div>
      )}

      {!canComment && loaded && threads.length === 0 && <p className="text-sm text-muted-foreground">No comments yet.</p>}

      {threads.length > 0 && (
        <ul className="flex flex-col">
          {threads.map((t) => {
            const jumpable = isJumpable(t.root, onFocusInlineThread);
            return (
              <li
                key={t.root.id}
                data-comment-id={t.root.id}
                className="group border-b border-border py-3 last:border-b-0"
              >
                <button
                  type="button"
                  disabled={!jumpable}
                  onClick={() => handleJump(t.root, onFocusInlineThread)}
                  className={`block w-full text-left ${jumpable ? "cursor-pointer" : "cursor-default"}`}
                >
                  <CommentHead comment={t.root} versionLabels={versionLabels} inline={Boolean(t.root.anchor)} />
                  <div className="mt-1 pl-7 leading-relaxed">
                    <RichCommentBody bodyJson={t.root.bodyJson} body={t.root.body} />
                  </div>
                </button>

                {t.replies.map((r) => (
                  <div key={r.id} data-comment-id={r.id} className="mt-3 pl-7">
                    <CommentHead comment={r} versionLabels={versionLabels} />
                    <div className="mt-1 pl-7 leading-relaxed">
                      <RichCommentBody bodyJson={r.bodyJson} body={r.body} />
                    </div>
                  </div>
                ))}

                {canComment && replyTo === t.root.id ? (
                  <div className="mt-2 pl-7">
                    <CommentComposer
                      autoFocus
                      currentUserId={currentUserId}
                      value={replyDraft}
                      onChange={setReplyDraft}
                      busy={busy}
                      placeholder="Reply…"
                      submitLabel="Post reply"
                      onCancel={() => {
                        setReplyDraft("");
                        setReplyTo(null);
                      }}
                      onSubmit={async (segments) => {
                        const ok = await post(segments, t.root.id);
                        if (ok && replyDraftRef.current === replyDraft) {
                          setReplyDraft("");
                          setReplyTo((now) => (now === t.root.id ? null : now));
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-center gap-3 pl-7 text-xs opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 touch:opacity-100">
                    {canComment && (
                      <button
                        type="button"
                        onClick={() => setReplyTo(t.root.id)}
                        className="text-muted-foreground hover:text-foreground touch:min-h-8 touch:px-2"
                      >
                        Reply
                      </button>
                    )}
                    {canComment && t.root.authorId === currentUserId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => remove(t.root.id)}
                        className="flex items-center gap-0.5 text-muted-foreground hover:text-destructive touch:min-h-8 touch:px-2"
                      >
                        <Trash2 className="size-icon-sm" /> Delete
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

// Avatar + author + timestamp line shared by roots and replies.
function CommentHead({
  comment,
  versionLabels,
  inline = false,
}: {
  comment: Comment;
  versionLabels?: Record<string, string>;
  inline?: boolean;
}) {
  return (
    <div className="flex items-center gap-2">
      <Avatar photoUrl={comment.authorPhotoUrl} name={comment.author} size="xs" className="shrink-0" />
      <span className="text-xs font-medium text-foreground">{comment.author}</span>
      <span className="text-xs text-muted-foreground">
        <VersionChip comment={comment} versionLabels={versionLabels} />
        {relativeTime(comment.createdAt)}
      </span>
      {inline && <span className="text-xs text-muted-foreground">· on selection</span>}
    </div>
  );
}

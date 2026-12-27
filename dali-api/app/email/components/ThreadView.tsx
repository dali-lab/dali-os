import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Z } from "~/components/ui/z";
import { useFetcher } from "react-router";
import { Archive, ChevronDown, Lock, MailOpen, Paperclip, Reply, Trash2 } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { IconButton } from "~/components/ui/IconButton";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { MentionTextInput } from "~/components/MentionTextInput";
import { MailBody } from "~/email/components/MailBody";
import { ApplicantLinkSection } from "~/email/components/ApplicantLinkSection";
import { Composer, type RecipientDirectory } from "~/email/components/Composer";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { cn } from "~/lib/cn";
import { formatBytes } from "~/lib/upload-client";
import { senderAddress, senderName, shortDate } from "~/email/lib/format";
import type { EmailPageData } from "~/email/lib/email.server";

type Loaded = Extract<NonNullable<EmailPageData["selected"]>, { error: false }>;

export function ThreadView({
  thread,
  accounts,
  drafts,
  aiEnabled,
  directory,
  expandButton,
  confirmLeaveRef,
  acting,
  onThreadAction,
}: {
  thread: Loaded;
  accounts: EmailPageData["accounts"];
  drafts: EmailPageData["drafts"];
  aiEnabled: boolean;
  directory: RecipientDirectory;
  expandButton: ReactNode;
  confirmLeaveRef?: RefObject<(() => Promise<boolean>) | null>;
  acting: boolean;
  onThreadAction: (intent: "archive" | "markUnread") => void;
}) {
  const commentFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const dialog = useDialog();
  const toast = useToast();
  const timeZone = useUserTimeZone();
  const [comment, setComment] = useState("");
  // Messages whose open state the reader flipped from the default (only the
  // newest message starts open).
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  const { accountId, threadId, messages, comments } = thread;
  const account = accounts.find((a) => a.id === accountId);
  const threadDraft = drafts.find((d) => d.accountId === accountId && d.threadId === threadId);
  const last = messages.at(-1);
  const replyTo = last
    ? senderAddress(last.from).toLowerCase() === account?.address.toLowerCase()
      ? last.to
      : senderAddress(last.from)
    : "";

  const [replying, setReplying] = useState(Boolean(threadDraft));
  const threadDraftId = threadDraft?.id;
  useEffect(() => {
    if (threadDraftId) setReplying(true);
  }, [threadDraftId]);

  const commenting = commentFetcher.state !== "idle";
  const postedComment = useRef<string | null>(null);
  const handledComment = useRef(commentFetcher.data);
  useEffect(() => {
    const data = commentFetcher.data;
    if (commenting || !data || handledComment.current === data) return;
    handledComment.current = data;
    const posted = postedComment.current;
    postedComment.current = null;
    if (data.error) toast.error(data.error);
    else if (posted !== null) setComment((text) => (text === posted ? "" : text));
  }, [commenting, commentFetcher.data, toast]);

  const postComment = () => {
    if (!comment.trim() || commenting) return;
    postedComment.current = comment;
    commentFetcher.submit({ intent: "comment", accountId, threadId, body: comment }, { method: "post" });
  };

  const deleteComment = async (commentId: string) => {
    const ok = await dialog.confirm({
      title: "Delete this comment?",
      description: "It disappears from the thread for everyone who can see it.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!ok) return;
    commentFetcher.submit({ intent: "deleteComment", commentId }, { method: "post" });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className={`sticky top-0 ${Z.sticky} -mb-4 flex items-start gap-3 bg-background pb-4`}>
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-medium text-foreground">
            {messages[0]?.subject || "(no subject)"}
          </h2>
          {account && <p className="mt-1 text-xs text-os-muted">{account.label}</p>}
        </div>
        <IconButton label="Mark unread" icon={MailOpen} disabled={acting} onClick={() => onThreadAction("markUnread")} />
        <IconButton label="Archive" icon={Archive} disabled={acting} onClick={() => onThreadAction("archive")} />
        {expandButton}
      </div>

      <div className="flex flex-col gap-3">
        {messages.map((m, i) => {
          const open = (i === messages.length - 1) !== toggled.has(m.id);
          const toggle = () =>
            setToggled((s) => {
              const next = new Set(s);
              if (!next.delete(m.id)) next.add(m.id);
              return next;
            });
          return (
            <article key={m.id} className="rounded-os-card bg-card border border-border">
              <button
                type="button"
                aria-expanded={open}
                className="group flex w-full flex-col gap-0.5 rounded-os-card px-4 pb-2 pt-4 text-left transition-colors hover:bg-os-hover active:bg-os-hover-strong"
                onClick={toggle}
              >
                <span className="flex w-full items-center gap-2">
                  <span className="truncate text-sm font-semibold text-foreground">{senderName(m.from)}</span>
                  <span className="ml-auto shrink-0 text-xs text-os-muted">{shortDate(m.date, timeZone)}</span>
                  <ChevronDown
                    aria-hidden
                    className={cn(
                      "size-icon shrink-0 text-os-muted transition-transform duration-open group-hover:text-foreground",
                      open && "rotate-180",
                    )}
                  />
                </span>
                {open ? (
                  <span className="truncate text-xs text-os-muted">To {m.to}{m.cc ? `, cc ${m.cc}` : ""}</span>
                ) : (
                  <span className="truncate text-sm text-os-muted">{m.text?.slice(0, 160) ?? ""}</span>
                )}
              </button>
              {open && (
                <div className="px-4 pb-4 motion-safe:animate-area-menu">
                  <div className="mt-1">
                    <MailBody html={m.html} text={m.text} />
                  </div>
                  {m.attachments.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {m.attachments.map((att, index) => {
                        const chip = (
                          <>
                            <Paperclip className="size-icon-sm shrink-0" />
                            <span className="truncate">{att.filename}</span>
                            {att.size > 0 && <span className="shrink-0 text-os-muted">{formatBytes(att.size)}</span>}
                          </>
                        );
                        // A part whose bytes came inline (no attachmentId) can't be
                        // fetched from Gmail, so it stays a plain, non-clickable chip.
                        return att.attachmentId ? (
                          <a
                            key={`${att.attachmentId}-${index}`}
                            href={`/api/email/attachment?account=${encodeURIComponent(accountId)}&thread=${encodeURIComponent(threadId)}&message=${encodeURIComponent(m.id)}&index=${index}`}
                            download={att.filename}
                            className={buttonClasses("secondary", "sm", "max-w-full")}
                          >
                            {chip}
                          </a>
                        ) : (
                          <Pill key={`${att.filename}-${index}`} className="max-w-full">
                            {chip}
                          </Pill>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {replying ? (
        <Composer
          accounts={accounts}
          accountId={accountId}
          threadId={threadId}
          draft={threadDraft}
          replyTo={replyTo}
          aiEnabled={aiEnabled}
          directory={directory}
          confirmLeaveRef={confirmLeaveRef}
          onDone={() => setReplying(false)}
        />
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setReplying(true)}>
            <Reply className="size-icon-sm" />
            Reply
          </Button>
        </div>
      )}
      {thread.applicantLinksEnabled && (
        <ApplicantLinkSection accountId={accountId} threadId={threadId} link={thread.applicantLink} />
      )}

      <section className="flex flex-col gap-2 rounded-os-card bg-card p-4 border border-border" aria-label="Private comments">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-os-muted">
          <Lock className="size-icon-sm" />
          Private comments. Only people with this inbox see them.
        </h3>
        {comments.map((c) => (
          <div key={c.id} className="group flex items-start gap-2">
            <Avatar name={c.author.name} photoUrl={c.author.photoUrl} userId={c.author.id} size="xs" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-os-muted">
                <span className="font-semibold text-foreground">{c.author.name}</span> · {shortDate(c.createdAt, timeZone)}
              </p>
              <p className="whitespace-pre-wrap text-sm text-foreground">{c.body}</p>
            </div>
            {c.mine && (
              <IconButton
                label="Delete comment"
                icon={Trash2}
                tone="destructive"
                disabled={commenting}
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
                onClick={() => void deleteComment(c.id)}
              />
            )}
          </div>
        ))}
        <div className="flex gap-2">
          <MentionTextInput
            placeholder="Add a comment, @ to mention someone"
            value={comment}
            onChange={setComment}
            onKeyDown={(e) => {
              if (e.key === "Enter") postComment();
            }}
            size="sm"
            wrapperClassName="relative min-w-0 flex-1"
          />
          <Button variant="secondary" onClick={postComment} pending={commenting} disabled={!comment.trim()}>
            Comment
          </Button>
        </div>
      </section>

    </div>
  );
}

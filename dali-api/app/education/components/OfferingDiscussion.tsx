import { useState } from "react";
import { Form } from "react-router";
import { Megaphone, Reply, Trash2 } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { Avatar } from "~/components/ui/Avatar";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { AddFormModal } from "./AddFormModal";
import { formatDateTime } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { TextArea } from "~/components/ui/TextArea";

export type DiscussionReply = {
  id: string;
  body: string;
  sentAt: string | Date;
  authorId: string;
  author: { firstName: string; lastName: string };
};

export type DiscussionPost = DiscussionReply & {
  kind: "Announcement" | "Message";
  replies: DiscussionReply[];
};

const name = (a: { firstName: string; lastName: string }) =>
  `${a.firstName} ${a.lastName}`.trim();

function DeletePost({ id, canDelete }: { id: string; canDelete: boolean }) {
  const confirmSubmit = useConfirmSubmit();
  if (!canDelete) return null;
  return (
    <Form
      method="post"
      className="ml-auto"
      onSubmit={confirmSubmit({
        title: "Delete this post?",
        description: "This removes it for everyone, along with any replies.",
        confirmLabel: "Delete",
        tone: "destructive",
      })}
    >
      <input type="hidden" name="intent" value="delete-announcement" />
      <input type="hidden" name="postId" value={id} />
      <button
        type="submit"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="size-icon-sm" aria-hidden />
        Delete
      </button>
    </Form>
  );
}

export function OfferingDiscussion({
  posts,
  currentUserId,
  canAnnounce = false,
  readOnly = false,
}: {
  posts: DiscussionPost[];
  currentUserId: string;
  canAnnounce?: boolean;
  readOnly?: boolean;
}) {
  const tz = useUserTimeZone();
  const [composing, setComposing] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-4">
      {canAnnounce && !readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted-foreground">
            Announcements notify every enrollee in-app and by email.
          </p>
          <div className="ml-auto">
            <Button type="button" onClick={() => setComposing(true)}>
              New announcement
            </Button>
          </div>
        </div>
      )}

      {posts.length === 0 && !readOnly && (
        <p className="text-sm text-muted-foreground">No announcements yet.</p>
      )}

      {posts.map((p) => {
        const announcement = p.kind === "Announcement";
        return (
          <article
            key={p.id}
            className={cn(
              "rounded-os-card p-5",
              announcement ? "bg-os-accent-ink/10" : "bg-card",
            )}
          >
            <header className="flex flex-wrap items-center gap-2">
              <Avatar name={name(p.author)} size="xs" />
              <span className="text-sm font-medium text-foreground">{name(p.author)}</span>
              {announcement && (
                <span className="inline-flex items-center gap-1 rounded-full bg-os-accent-ink/20 px-2.5 py-0.5 text-xs font-semibold text-os-accent-ink">
                  <Megaphone className="size-icon-sm" />
                  Announcement
                </span>
              )}
              <span className="text-sm text-muted-foreground">
                {formatDateTime(p.sentAt as never, tz)}
              </span>
              <DeletePost
                id={p.id}
                canDelete={!readOnly && (p.authorId === currentUserId || canAnnounce)}
              />
            </header>

            <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">{p.body}</p>

            {p.replies.length > 0 && (
              <ul className="mt-4 flex flex-col gap-3 border-l-2 border-border pl-4">
                {p.replies.map((r) => (
                  <li key={r.id}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Avatar name={name(r.author)} size="xs" />
                      <span className="text-sm font-medium text-foreground">
                        {name(r.author)}
                      </span>
                      {r.authorId === currentUserId && (
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          You
                        </span>
                      )}
                      <span className="text-sm text-muted-foreground">
                        {formatDateTime(r.sentAt as never, tz)}
                      </span>
                      <DeletePost
                        id={r.id}
                        canDelete={!readOnly && (r.authorId === currentUserId || canAnnounce)}
                      />
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{r.body}</p>
                  </li>
                ))}
              </ul>
            )}

            {readOnly ? null : replyTo === p.id ? (
              <Form
                method="post"
                onSubmit={() => queueMicrotask(() => setReplyTo(null))}
                className="mt-3 flex flex-col gap-2"
              >
                <input type="hidden" name="intent" value="post-announcement" />
                <input type="hidden" name="parentId" value={p.id} />
                <input type="hidden" name="kind" value="Message" />
                <label className="sr-only" htmlFor={`reply-${p.id}`}>
                  Reply
                </label>
                <TextArea
                  id={`reply-${p.id}`}
                  name="body"
                  required
                  rows={2}
                  autoFocus
                  placeholder="Write a reply…"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className={buttonClasses("ghost")}
                  >
                    Cancel
                  </button>
                  <Button type="submit">
                    Reply
                  </Button>
                </div>
              </Form>
            ) : (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => setReplyTo(p.id)}
                  className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
                >
                  <Reply className="size-icon-sm" />
                  Reply
                </button>
              </div>
            )}
          </article>
        );
      })}

      <AddFormModal
        open={composing}
        onClose={() => setComposing(false)}
        title="New announcement"
        subtitle="Goes to every approved enrollee, in-app and by email."
        intent="post-announcement"
        submitLabel="Send announcement"
        hiddenFields={{ kind: "Announcement" }}
      >
        <label className="flex flex-col gap-2">
          <span className="os-field-label inline-flex items-center gap-1.5">
            <Megaphone className="size-icon-sm" />
            Announcement
          </span>
          <TextArea name="body" required rows={4} placeholder="Reminder: bring your laptops tomorrow…" />
        </label>
      </AddFormModal>
    </div>
  );
}

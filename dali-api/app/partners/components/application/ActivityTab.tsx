// Activity tab, shared by PartnerApplicationModal and the full page:
// PartnerActivityFeed's timeline plus a note composer kept OUTSIDE it (so the
// same feed component works unmodified on both the modal, which can't rely
// on PartnerActivityFeed's own <Form> — that posts to whatever route it's
// mounted under — and the full page, which could use either). Email threads
// with partners@, when loaded, show as a short adjoining list.

import { useState } from "react";
import { Link } from "react-router";
import { Mail, Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { MentionTextInput } from "~/components/MentionTextInput";
import { relativeTime } from "~/lib/relative-time";
import { PartnerActivityFeed, type PartnerActivity } from "../PartnerActivityFeed";
import type { ApplicationEmailThread } from "../../lib/partner-application-detail";
import { postPartnerApplicationIntent } from "../../lib/partner-detail-fetch";

const NOTE_MAX = 10_000;

export function ActivityTab({
  applicationId,
  activities,
  actorNames,
  emailThreads = [],
  canEdit,
  limit,
  viewAllHref,
  card = false,
  onChanged,
}: {
  applicationId: string;
  activities: PartnerActivity[];
  actorNames: Record<string, string>;
  emailThreads?: ApplicationEmailThread[];
  canEdit: boolean;
  /** Caps the rendered rows (the modal's 8–10 row convention). Omit for the full page. */
  limit?: number;
  /** Shown as a "View all" link when `limit` trims the list. */
  viewAllHref?: string;
  /** Draws the titled card the organization and contact pages use, with the note box behind Add note. */
  card?: boolean;
  onChanged: () => void;
}) {
  const [note, setNote] = useState("");
  const [composing, setComposing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shown = limit ? activities.slice(0, limit) : activities;
  const truncated = limit !== undefined && activities.length > limit;

  async function postNote() {
    const body = note.trim();
    if (!body || posting) return;
    setPosting(true);
    setError(null);
    const res = await postPartnerApplicationIntent(applicationId, "note", { body });
    setPosting(false);
    if (!res.ok) {
      setError(res.error ?? "Couldn't post that note.");
      return;
    }
    setNote("");
    setComposing(false);
    onChanged();
  }

  const composer = canEdit && (
    <div className="flex flex-col gap-2">
      <MentionTextInput
        multiline
        value={note}
        onChange={setNote}
        rows={2}
        maxLength={NOTE_MAX}
        placeholder="Add an internal note, @ to mention someone…"
        className="w-full resize-y rounded-xl border px-3 py-2.5 text-sm text-foreground focus:border-os-accent-ink focus:outline-none"
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex justify-end">
        <Button pending={posting} variant={card ? "primary" : "secondary"} onClick={() => void postNote()} disabled={!note.trim() || posting}>
          Add note
        </Button>
      </div>
    </div>
  );

  const body = (
    <div className="flex flex-col gap-3">
      <PartnerActivityFeed flat activities={shown} actorNames={actorNames} canEdit={false} />

      {truncated && viewAllHref && (
        <Link to={viewAllHref} className="self-start text-xs font-medium text-os-accent-ink hover:underline">
          View all {activities.length} activity rows →
        </Link>
      )}

      {emailThreads.length > 0 && (
        <section className="rounded-xl bg-os-well">
          <header className="px-4 pt-3 pb-1">
            <h3 className="text-xs font-semibold text-foreground">Email with partners@</h3>
          </header>
          <ul className="divide-y divide-border">
            {emailThreads.slice(0, limit ?? emailThreads.length).map((t) => (
              <li key={t.indexId} className="flex items-start gap-3 px-4 py-2.5">
                <Mail className="mt-0.5 size-icon-sm shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-foreground">{t.subject || "(no subject)"}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.messageCount} message{t.messageCount === 1 ? "" : "s"} · {relativeTime(t.lastAt)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!card && composer}
    </div>
  );

  if (!card) return body;
  return (
    <section className="rounded-os-card border border-border bg-card">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">Activity</h2>
        {canEdit && (
          <Button variant="ghost" onClick={() => setComposing((v) => !v)} aria-expanded={composing}>
            <Plus className="size-icon-sm" /> Add note
          </Button>
        )}
      </header>
      {composing && composer && <div className="border-b border-border p-4">{composer}</div>}
      <div className="p-4">{body}</div>
    </section>
  );
}

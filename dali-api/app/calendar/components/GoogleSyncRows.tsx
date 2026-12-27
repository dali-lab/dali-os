import type { ReactNode } from "react";
import { Link, useFetcher } from "react-router";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { relativeTime } from "~/lib/relative-time";
import { useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";
import { CALENDAR_CONNECT_URL } from "~/calendar/lib/sync-error";
import { updatedFromGoogleText } from "~/calendar/lib/google-sync-copy";
import type { GoogleSyncState } from "~/calendar/lib/google-sync-state.server";

const linkClass = buttonClasses("ghost", "sm", "shrink-0");

export function GoogleUpdatedLine({ updated }: { updated: GoogleSyncState["updated"] }) {
  if (!updated) return null;
  return <p className="text-sm text-os-muted">{updatedFromGoogleText(updated.what, relativeTime(updated.atIso))}</p>;
}

function InfoRow({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-os-item bg-card px-4 py-3">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{children}</p>
      {action}
    </div>
  );
}

export function GoogleSyncRows({ meetingId, state }: { meetingId: string; state: GoogleSyncState }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  useFetcherErrorToast(fetcher);
  const dialog = useDialog();
  const busy = fetcher.state !== "idle";
  const { continuation, unreachable, maybeDeleted } = state;
  if (!continuation && !unreachable && !maybeDeleted) return null;

  async function cancelInDali() {
    const ok = await dialog.confirm({
      title: "Cancel this meeting in DALI OS?",
      description:
        "The meeting is marked cancelled here. Notes and attendance stay, and nobody is emailed. Nothing changes in Google Calendar.",
      confirmLabel: "Cancel meeting",
      tone: "destructive",
    });
    if (ok) fetcher.submit({ intent: "cancel-maybe-deleted" }, { method: "post", action: `/calendar/meeting/${meetingId}` });
  }

  return (
    <div className="flex flex-col gap-2">
      {continuation && (
        <InfoRow
          action={
            <Link to={`/calendar/meeting/${continuation.id}`} className={linkClass}>
              {continuation.linkLabel}
            </Link>
          }
        >
          {continuation.text}
        </InfoRow>
      )}
      {unreachable && (
        <InfoRow
          action={
            unreachable.kind === "reconnect" ? (
              <a href={CALENDAR_CONNECT_URL} target="_top" rel="noopener" className={linkClass}>
                Reconnect Google
              </a>
            ) : undefined
          }
        >
          {unreachable.text}
        </InfoRow>
      )}
      {maybeDeleted && (
        <InfoRow
          action={
            <div className="flex shrink-0 items-center gap-2">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => fetcher.submit({ intent: "keep-maybe-deleted" }, { method: "post", action: `/calendar/meeting/${meetingId}` })}
              >
                Keep meeting
              </Button>
              <Button variant="secondary" tone="danger" disabled={busy} onClick={() => void cancelInDali()}>
                Cancel in DALI OS
              </Button>
            </div>
          }
        >
          {maybeDeleted.text}
        </InfoRow>
      )}
    </div>
  );
}

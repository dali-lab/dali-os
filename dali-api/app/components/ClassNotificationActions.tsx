import { useState } from "react";
import { useRevalidator } from "react-router";
import { Check, RefreshCw, X } from "lucide-react";
import { notifyTasksChanged } from "~/components/RsvpButtons";
import { buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";

export const CLASS_CHANGE_EVENT = "class.schedule_changed";
export const CLASS_REMINDER_EVENT = "class.add_reminder";

type ClassAction = "update" | "keep" | "not-taking";

type ActionNotification = {
  id: string;
  eventType?: string;
  memberClassId?: string | null;
  termId?: string | null;
};

export function hasClassActions(n: ActionNotification): boolean {
  return (
    (n.eventType === CLASS_CHANGE_EVENT && !!n.memberClassId) ||
    (n.eventType === CLASS_REMINDER_EVENT && !!n.termId)
  );
}

const cta = (primary: boolean) => buttonClasses(primary ? "primary" : "secondary", "md", "os-cta");
const icon = "h-[15px] w-[15px] [stroke-width:1.5]";

export function ClassNotificationActions({
  notification,
  onDone,
}: {
  notification: ActionNotification;
  onDone?: () => void;
}) {
  const toast = useToast();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState<ClassAction | null>(null);

  async function run(action: ClassAction) {
    setBusy(action);
    try {
      const res = await fetch(`/api/notifications/${notification.id}/class-action`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => ({}))) as { summary?: string; error?: string };
      if (!res.ok) {
        toast.error(json.error ?? "Couldn't do that. Try again from Calendar settings.");
        setBusy(null);
        return;
      }
      if (json.summary) toast.success(json.summary);
      onDone?.();
      revalidator.revalidate();
      notifyTasksChanged();
    } catch {
      toast.error("Couldn't reach DALI. Check your connection and try again.");
      setBusy(null);
    }
  }

  if (notification.eventType === CLASS_CHANGE_EVENT) {
    return (
      <>
        <button type="button" className={cta(true)} disabled={busy !== null} onClick={() => run("update")}>
          <RefreshCw className={busy === "update" ? `${icon} animate-spin` : icon} aria-hidden />
          {busy === "update" ? "Updating…" : "Update calendar"}
        </button>
        <button type="button" className={cta(false)} disabled={busy !== null} onClick={() => run("keep")}>
          <Check className={icon} aria-hidden />
          Keep mine
        </button>
      </>
    );
  }

  return (
    <button type="button" className={cta(false)} disabled={busy !== null} onClick={() => run("not-taking")}>
      <X className={icon} aria-hidden />
      {busy === "not-taking" ? "Saving…" : "Not taking classes this term"}
    </button>
  );
}

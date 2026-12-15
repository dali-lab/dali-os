import type { ConfirmOptions } from "~/components/ui/dialog";
import { APPLICATION_TZ, APPLICATION_TZ_LABEL } from "~/lib/timezone";

export function formatCloseDate(closeDate: Date): string {
  return `${closeDate.toLocaleString("en-US", {
    timeZone: APPLICATION_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })} ${APPLICATION_TZ_LABEL}`;
}

export function openApplicationsConfirm({
  cycleId,
  closeDate,
  onOpened,
}: {
  cycleId: string;
  closeDate: Date | null;
  onOpened: () => void;
}): ConfirmOptions {
  return {
    title: "Open applications for this cycle?",
    tone: "destructive",
    confirmLabel: "Open",
    description: (
      <span className="block space-y-2">
        <span className="block">
          <span className="font-semibold text-foreground">This can't be undone.</span> Once applications open, you can't return the cycle to Draft.
        </span>
        <span className="block">The general challenge and per-domain challenges will no longer be editable while the cycle is open.</span>
        {closeDate && (
          <span className="block">
            <span className="font-medium text-foreground">Applications close: </span>
            {formatCloseDate(closeDate)}
          </span>
        )}
      </span>
    ),
    onConfirm: async () => {
      try {
        const res = await fetch(`/api/hiring/cycles/${cycleId}/status`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ newStatus: "Open" }),
        });
        if (res.ok) {
          onOpened();
          return;
        }
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        return body.error ?? `Couldn't open applications (HTTP ${res.status}).`;
      } catch (e) {
        return e instanceof Error ? e.message : "Network error opening applications.";
      }
    },
  };
}

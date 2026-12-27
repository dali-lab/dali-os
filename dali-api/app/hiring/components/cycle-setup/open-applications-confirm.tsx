import { formatDeadline } from "~/lib/display";
import type { ConfirmOptions } from "~/components/ui/dialog";

export function formatCloseDate(closeDate: Date): string {
  return formatDeadline(closeDate);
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

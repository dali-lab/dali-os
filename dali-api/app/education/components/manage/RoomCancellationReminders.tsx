import { useFetcher } from "react-router";
import { Button } from "~/components/ui/Button";
import type { EmsCancellationReminderItem } from "~/education/lib/ems-booking";
import { formatSessionWhen } from "~/lib/display";

export function RoomCancellationReminders({
  reminders,
  isCore,
  tz,
}: {
  reminders: EmsCancellationReminderItem[];
  isCore: boolean;
  tz: string;
}) {
  if (reminders.length === 0) return null;
  return (
    <section aria-label="Rooms to cancel in EMS" className="rounded-os-card border border-border bg-card px-5 py-4">
      <h2 className="text-base font-semibold text-foreground">Rooms to cancel in EMS</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        These sessions were deleted, but their rooms may still be reserved.{" "}
        {isCore ? "Cancel each one in EMS, then mark it here." : "Ask Core to cancel them."}
      </p>
      <ul className="mt-2 flex flex-col divide-y divide-border">
        {reminders.map((r) => (
          <ReminderRow key={r.id} reminder={r} isCore={isCore} tz={tz} />
        ))}
      </ul>
    </section>
  );
}

function ReminderRow({ reminder: r, isCore, tz }: { reminder: EmsCancellationReminderItem; isCore: boolean; tz: string }) {
  const fetcher = useFetcher();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">
          {r.roomName}, {r.sessionTitle}
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {formatSessionWhen(r.datetime, r.endsAt, tz)}
          {". "}
          {r.summaryUrl ? (
            <a href={r.summaryUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
              EMS #{r.emsReservationId}
            </a>
          ) : (
            `EMS #${r.emsReservationId}`
          )}
        </p>
      </div>
      {isCore && (
        <Button
          variant="secondary"
          size="sm"
          pending={fetcher.state !== "idle"}
          aria-label={`Mark ${r.roomName} for ${r.sessionTitle} as cancelled`}
          onClick={() => fetcher.submit({ intent: "clear-ems-reminder", reminderId: r.id }, { method: "post" })}
        >
          Mark as cancelled
        </Button>
      )}
    </li>
  );
}

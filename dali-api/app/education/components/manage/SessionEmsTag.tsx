import type { StatusMeaning } from "~/lib/status-meaning";
import { useFetcher } from "react-router";
import { ChevronDown } from "lucide-react";
import { Pill } from "~/components/ui/Pill";
import { Menu } from "~/components/ui/floating";
import { useDialog } from "~/components/ui/dialog";
import type { EmsApprovalStatus } from "~/generated/prisma/enums";
import { EMS_APPROVAL_STATUSES, isEmsApprovalStatus, type OfferingEmsBooking } from "~/education/lib/ems-booking";

const STATUS: Record<EmsApprovalStatus, { label: string; tone: StatusMeaning }> = {
  Confirmed: { label: "Room booked", tone: "done" },
  Pending: { label: "Room needs approval", tone: "waiting" },
  Denied: { label: "Room rejected", tone: "stopped" },
};

export function SessionEmsTag({ booking, canEdit }: { booking: OfferingEmsBooking; canEdit: boolean }) {
  const fetcher = useFetcher();
  const { confirm } = useDialog();
  const pending = fetcher.formData?.get("status");
  const status = isEmsApprovalStatus(pending) ? pending : booking.approvalStatus;
  const { label, tone } = STATUS[status];

  const setStatus = (next: EmsApprovalStatus) =>
    fetcher.submit({ intent: "set-ems-approval", bookingId: booking.id, status: next }, { method: "post" });

  const remove = async () => {
    const ok = await confirm({
      title: "Remove this room booking?",
      description: `This removes the ${booking.roomName} booking from DALI OS only. Cancel the reservation in EMS yourself.`,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) fetcher.submit({ intent: "remove-ems-booking", bookingId: booking.id }, { method: "post" });
  };

  return (
    <span className="inline-flex items-center gap-2">
      {canEdit ? (
        <Menu
          trigger={
            <button type="button" aria-label={`EMS status: ${label}`} className="inline-flex items-center">
              <Pill dot={tone}>
                {label}
                <ChevronDown className="size-icon-sm" aria-hidden />
              </Pill>
            </button>
          }
        >
          {EMS_APPROVAL_STATUSES.map((s) => (
            <Menu.Item key={s} checked={s === status} onSelect={() => setStatus(s)}>
              {STATUS[s].label}
            </Menu.Item>
          ))}
          <Menu.Item destructive onSelect={remove}>
            Remove booking
          </Menu.Item>
        </Menu>
      ) : (
        <Pill dot={tone}>
          {label}
        </Pill>
      )}
      {booking.summaryUrl && (
        <a
          href={booking.summaryUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-muted-foreground underline-offset-2 hover:underline"
        >
          EMS #{booking.emsReservationId}
        </a>
      )}
    </span>
  );
}

export function EmsRoomName({ room }: { room: string }) {
  return (
    <span title="Booked in EMS" className="min-w-0 truncate rounded-full border border-border px-2 py-0.5 text-foreground">
      {room}
    </span>
  );
}

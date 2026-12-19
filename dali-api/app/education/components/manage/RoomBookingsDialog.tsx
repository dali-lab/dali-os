import { useId } from "react";
import { CalendarCheck } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { buttonClasses } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { EMS_ROOM_REQUEST_URL, type OfferingEmsBooking } from "~/education/lib/ems-booking";
import { isSessionUpcoming } from "~/education/lib/session-time";
import { formatSessionWhen } from "~/lib/display";
import { SessionEmsTag } from "./SessionEmsTag";

export type RoomBookingSession = {
  id: string;
  label: string;
  datetime: string | Date;
  endsAt: string | Date | null;
  location: string | null;
};

export function roomBookingCounts(sessions: RoomBookingSession[], bookings: Record<string, OfferingEmsBooking>, now = new Date()) {
  const upcoming = sessions.filter((s) => isSessionUpcoming(s, now));
  return {
    upcoming: upcoming.length,
    pending: upcoming.filter((s) => bookings[s.id]?.approvalStatus === "Pending").length,
    needsRoom: upcoming.filter((s) => !bookings[s.id] || bookings[s.id]!.approvalStatus === "Denied").length,
  };
}

export function RoomBookingsDialog({
  sessions,
  bookings,
  isCore,
  tz,
  onClose,
}: {
  sessions: RoomBookingSession[];
  bookings: Record<string, OfferingEmsBooking>;
  isCore: boolean;
  tz: string;
  onClose: () => void;
}) {
  const titleId = useId();
  const { upcoming, pending, needsRoom } = roomBookingCounts(sessions, bookings);
  const summary = [
    pending > 0 && `${pending} ${pending === 1 ? "needs" : "need"} approval`,
    needsRoom > 0 && `${needsRoom} upcoming without a room`,
  ].filter(Boolean);

  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("max-w-2xl")}>
      <ModalHeader
        titleId={titleId}
        title="Room bookings"
        subtitle={summary.length ? summary.join(" · ") : upcoming ? "Every upcoming session has a room" : "No upcoming sessions"}
        onClose={onClose}
        actions={
          isCore && needsRoom > 0 ? (
            <a href={EMS_ROOM_REQUEST_URL} target="_blank" rel="noreferrer" className={buttonClasses("secondary", "sm")}>
              <CalendarCheck className="h-4 w-4" aria-hidden />
              Book rooms in EMS
            </a>
          ) : null
        }
      />
      <ul className="flex flex-col divide-y divide-border">
        {sessions.map((s) => {
          const booking = bookings[s.id];
          const past = !isSessionUpcoming(s);
          return (
            <li key={s.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">{s.label}</p>
                <p className="mt-0.5 text-sm text-os-grey">
                  {formatSessionWhen(s.datetime, s.endsAt, tz)}
                  {` · ${booking?.roomName ?? s.location ?? "No room"}`}
                </p>
              </div>
              <div className="shrink-0">
                {booking ? (
                  <SessionEmsTag booking={booking} canEdit={isCore} />
                ) : (
                  <Pill size="sm">{past ? "Past" : "No room"}</Pill>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {isCore && (
        <p className="mt-2 border-t border-border pt-3 text-xs text-os-grey">
          Rooms are booked with the DALI OS EMS Room Booking extension for Chrome.{" "}
          <a href="/api/ems/extension.zip" download className="text-foreground underline underline-offset-2">
            Download the extension
          </a>
          {" · "}
          <a href="/help/articles/ems-booking-extension" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
            How to install it
          </a>
        </p>
      )}
    </Modal>
  );
}

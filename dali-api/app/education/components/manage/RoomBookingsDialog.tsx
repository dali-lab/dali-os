import { useEffect, useId, useState } from "react";
import { useFetcher } from "react-router";
import { CalendarCheck } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { useDialog } from "~/components/ui/dialog";
import { Pill } from "~/components/ui/Pill";
import { EMS_ROOM_REQUEST_URL, type OfferingEmsBooking } from "~/education/lib/ems-booking";
import { isSessionUpcoming } from "~/education/lib/session-time";
import { formatSessionWhen } from "~/lib/display";
import { EmsRoomName, SessionEmsTag } from "./SessionEmsTag";

export type RoomBookingSession = {
  id: string;
  label: string;
  datetime: string | Date;
  endsAt: string | Date;
  location: string | null;
};

const inEms = (booking: OfferingEmsBooking | undefined) => !!booking && booking.approvalStatus !== "Denied";

export function roomBookingCounts(sessions: RoomBookingSession[], bookings: Record<string, OfferingEmsBooking>, now = new Date()) {
  const upcoming = sessions.filter((s) => isSessionUpcoming(s, now));
  const notInEms = upcoming.filter((s) => !inEms(bookings[s.id]));
  return {
    upcoming: upcoming.length,
    pending: upcoming.filter((s) => bookings[s.id]?.approvalStatus === "Pending").length,
    needsRoom: notInEms.length,
    typedIn: notInEms.filter((s) => s.location?.trim()).length,
    noRoom: notInEms.filter((s) => !s.location?.trim()).length,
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
  const fetcher = useFetcher();
  const roomFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const { confirm, prompt } = useDialog();
  const booked = sessions.flatMap((s) => bookings[s.id] ?? []);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (roomFetcher.state === "idle" && roomFetcher.data?.ok) setSelected(new Set());
  }, [roomFetcher.state, roomFetcher.data]);

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const setRoom = async () => {
    const picked = sessions.filter((s) => selected.has(s.id));
    const locations = new Set(picked.map((s) => s.location ?? ""));
    const inEmsNow = picked.filter((s) => bookings[s.id]);
    const reservations = [...new Set(inEmsNow.map((s) => `EMS #${bookings[s.id]!.emsReservationId}`))].join(", ");
    const room = await prompt({
      title: picked.length === 1 ? "Set the room for 1 session" : `Set the room for ${picked.length} sessions`,
      description: inEmsNow.length
        ? `${inEmsNow.length === picked.length ? (picked.length === 1 ? "This session is" : "All of these are") : `${inEmsNow.length} of these are`} booked in EMS (${reservations}). Setting a room removes those bookings from DALI OS. Cancel them in EMS yourself. Leave it empty to clear the room.`
        : "Type the room yourself. This doesn't book it in EMS. Leave it empty to clear it.",
      label: "Room",
      placeholder: "Makerspace",
      defaultValue: locations.size === 1 ? [...locations][0] : "",
      confirmLabel: "Set",
    });
    if (room === null) return;
    const form = new FormData();
    form.set("intent", "set-sessions-location");
    form.set("location", room.trim());
    for (const s of picked) form.append("sessionId", s.id);
    roomFetcher.submit(form, { method: "post" });
  };

  const removeAll = async () => {
    const reservations = [...new Set(booked.map((b) => `EMS #${b.emsReservationId}`))].join(", ");
    const ok = await confirm({
      title: `Remove all ${booked.length} room bookings?`,
      description: `This removes them from DALI OS only, along with the links to EMS. Note these reservations and cancel them in EMS yourself: ${reservations}.`,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (!ok) return;
    const form = new FormData();
    form.set("intent", "remove-ems-booking");
    for (const b of booked) form.append("bookingId", b.id);
    fetcher.submit(form, { method: "post" });
  };

  const { upcoming, pending, needsRoom, typedIn, noRoom } = roomBookingCounts(sessions, bookings);
  const summary = [
    pending > 0 && `${pending} ${pending === 1 ? "needs" : "need"} approval`,
    typedIn > 0 && `${typedIn} upcoming typed in`,
    noRoom > 0 && `${noRoom} upcoming without a room`,
  ].filter(Boolean);
  const allSelected = sessions.length > 0 && selected.size === sessions.length;

  return (
    <Modal open onClose={onClose} labelledBy={titleId} containerClassName={modalCardClass("large")}>
      <ModalHeader
        titleId={titleId}
        title="Room bookings"
        subtitle={summary.length ? summary.join(", ") : upcoming ? "Every upcoming session is booked in EMS" : "No upcoming sessions"}
        onClose={onClose}
        actions={
          isCore && needsRoom > 0 ? (
            <a href={EMS_ROOM_REQUEST_URL} target="_blank" rel="noreferrer" className={buttonClasses("secondary")}>
              <CalendarCheck className="size-icon" aria-hidden />
              Book rooms in EMS
            </a>
          ) : null
        }
      />
      {sessions.length > 0 && (
        <div className="pb-1">
          <Checkbox
            tone="os"
            label="Select all"
            checked={allSelected}
            indeterminate={selected.size > 0 && !allSelected}
            onChange={(e) => setSelected(e.target.checked ? new Set(sessions.map((s) => s.id)) : new Set())}
          />
        </div>
      )}
      <ul className="flex flex-col divide-y divide-border">
        {sessions.map((s) => {
          const booking = bookings[s.id];
          const past = !isSessionUpcoming(s);
          const typed = booking ? null : s.location?.trim();
          return (
            <li key={s.id} className="flex items-start gap-3 py-3">
              <Checkbox
                tone="os"
                aria-label={`Select ${s.label}`}
                checked={selected.has(s.id)}
                onChange={(e) => toggle(s.id, e.target.checked)}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{s.label}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{formatSessionWhen(s.datetime, s.endsAt, tz)}</p>
                {booking && (
                  <p className="mt-1 flex text-sm">
                    <EmsRoomName room={booking.roomName} />
                  </p>
                )}
                {typed && <p className="mt-0.5 text-sm text-muted-foreground">{typed}</p>}
              </div>
              <div className="shrink-0">
                {booking ? (
                  <SessionEmsTag booking={booking} canEdit={isCore} />
                ) : (
                  past ? <Pill>Past</Pill> : !typed && <Pill>No room</Pill>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
          {roomFetcher.state === "idle" && roomFetcher.data?.error && (
            <span role="alert" className="text-sm text-destructive">
              {roomFetcher.data.error}
            </span>
          )}
          <span className="text-sm text-muted-foreground">{selected.size} selected</span>
          <Button variant="secondary" size="sm" pending={roomFetcher.state !== "idle"} onClick={() => void setRoom()}>
            Set room
          </Button>
        </div>
      )}
      {isCore && booked.length > 1 && (
        <div className="flex justify-end border-t border-border pt-3">
          <Button variant="secondary" tone="danger" size="sm" disabled={fetcher.state !== "idle"} onClick={removeAll}>
            Remove all bookings
          </Button>
        </div>
      )}
      {isCore && (
        <p className="mt-2 border-t border-border pt-3 text-xs text-muted-foreground">
          Rooms are booked with the DALI OS EMS Room Booking extension for Chrome.{" "}
          <a href="/api/ems/extension.zip" download className="text-foreground underline underline-offset-2">
            Download the extension
          </a>
          {". "}
          <a href="/help/articles/ems-booking-extension" target="_blank" rel="noreferrer" className="text-foreground underline underline-offset-2">
            How to install it
          </a>
        </p>
      )}
    </Modal>
  );
}

import { Link, useRevalidator } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { LinkArtIcon } from "~/components/LinkArt";
import type { EventBookingDTO } from "~/calendar/lib/types";

const eyebrow = "text-[11px] font-semibold uppercase tracking-widest text-os-grey";

function GuestBlock({ booking, onCancel }: { booking: EventBookingDTO; onCancel: (b: EventBookingDTO) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className={eyebrow}>Guest</p>
        <p className="text-sm text-foreground">
          {booking.guestName} <span className="text-os-muted">· {booking.guestEmail}</span>
        </p>
      </div>
      {booking.note && (
        <div>
          <p className={eyebrow}>Note</p>
          <p className="whitespace-pre-wrap text-sm text-foreground">{booking.note}</p>
        </div>
      )}
      <div>
        <button
          type="button"
          onClick={() => onCancel(booking)}
          className="text-[13px] font-semibold text-destructive hover:underline"
        >
          Cancel booking
        </button>
      </div>
    </div>
  );
}

export function BookingPopoverInfo({ bookings }: { bookings: EventBookingDTO[] | undefined }) {
  const flagOn = useFeatureFlag("booking-links");
  const dialog = useDialog();
  const toast = useToast();
  const revalidator = useRevalidator();
  if (!flagOn || !bookings || bookings.length === 0) return null;
  const first = bookings[0];

  async function cancel(booking: EventBookingDTO) {
    const note = await dialog.prompt({
      title: `Cancel the booking with ${booking.guestName}?`,
      description: "The guest gets a cancellation email, and the meeting is removed from both calendars.",
      label: "Note to the guest (optional)",
      confirmLabel: "Cancel booking",
      tone: "destructive",
    });
    if (note === null) return;
    const result = await fetch(`/api/booking-links/bookings/${booking.id}/cancel`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ note: note.trim() || null }),
    });
    if (!result.ok) return toast.error("Couldn't cancel the booking. Try again.");
    toast.success("Booking cancelled.");
    revalidator.revalidate();
  }

  return (
    <div className="mt-3.5 flex flex-col gap-3 border-t border-os-container pt-3" onPointerDown={(ev) => ev.stopPropagation()}>
      <p className="flex items-center gap-2 text-sm text-foreground">
        <LinkArtIcon linkId={first.linkId} artSalt={first.artSalt} size={20} />
        <span>
          Booked through your{" "}
          <Link to={`/calendar/booking-links/${first.linkId}`} className="font-semibold text-os-accent hover:underline">
            {first.linkTitle}
          </Link>{" "}
          link
        </span>
      </p>
      {bookings.map((b) => (
        <GuestBlock key={b.id} booking={b} onCancel={cancel} />
      ))}
    </div>
  );
}

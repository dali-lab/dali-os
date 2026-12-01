// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { BookingPopoverInfo } from "~/calendar/components/BookingPopoverInfo";
import type { EventBookingDTO } from "~/calendar/lib/types";
import { bodyText, clickText, flush, mockFetch, mountPage } from "~/booking/components/__tests__/harness";

const booking: EventBookingDTO = {
  id: "b1",
  linkId: "l1",
  linkTitle: "General meeting",
  artSalt: null,
  guestName: "Grace Hopper",
  guestEmail: "grace@example.org",
  note: "Hoping to talk through an app idea.",
};

afterEach(() => vi.unstubAllGlobals());

describe("BookingPopoverInfo", () => {
  it("names the link, the guest and their note", async () => {
    await mountPage(<BookingPopoverInfo bookings={[booking]} />);
    expect(bodyText()).toContain("Booked through your General meeting link");
    expect(document.body.querySelector("a[href='/calendar/booking-links/l1']")?.textContent).toBe("General meeting");
    expect(bodyText()).toContain("Grace Hopper");
    expect(bodyText()).toContain("grace@example.org");
    expect(bodyText()).toContain("Hoping to talk through an app idea.");
    expect(document.body.querySelector("[data-link-art]")).not.toBeNull();
  });

  it("omits the note block when the guest left none", async () => {
    await mountPage(<BookingPopoverInfo bookings={[{ ...booking, note: null }]} />);
    expect(bodyText()).not.toContain("Note");
  });

  it("renders nothing without bookings or with the flag off", async () => {
    await mountPage(<BookingPopoverInfo bookings={undefined} />);
    expect(bodyText()).not.toContain("Booked through");
    await mountPage(<BookingPopoverInfo bookings={[booking]} />, { flags: { "booking-links": false } });
    expect(bodyText()).not.toContain("Booked through");
  });

  it("cancels a booking with the note typed into the prompt", async () => {
    const fetchMock = mockFetch();
    fetchMock.reply(200, { ok: true });
    await mountPage(<BookingPopoverInfo bookings={[booking]} />);
    await clickText(document.body, "Cancel booking");
    const field = document.body.querySelector<HTMLInputElement>("[role='dialog'] input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Sorry, something came up.");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await clickText(document.body, "Cancel booking", "[role='dialog'] button");
    await flush();
    expect(fetchMock.last()).toEqual({
      url: "/api/booking-links/bookings/b1/cancel",
      method: "POST",
      body: { note: "Sorry, something came up." },
    });
    expect(bodyText()).toContain("Booking cancelled.");
  });

  it("does nothing when the prompt is dismissed", async () => {
    const fetchMock = mockFetch();
    await mountPage(<BookingPopoverInfo bookings={[booking]} />);
    await clickText(document.body, "Cancel booking");
    await clickText(document.body, "Cancel", "[role='dialog'] button");
    expect(fetchMock.fn).not.toHaveBeenCalled();
  });
});

import { useEffect, useMemo, useState } from "react";
import { cancelBooking, fetchSlots, rescheduleBooking } from "~/booking/lib/guest-api";
import {
  dayHeading,
  detectTimezone,
  formatLong,
  formatShort,
  formatTime,
  ymdIn,
  zoneName,
} from "~/booking/lib/guest-time";
import type { ManageView } from "~/booking/lib/types";
import { cn } from "~/lib/cn";
import { GuestHeading, GuestShell } from "./GuestShell";
import { DayStrip, MonthGrid, TimezoneBar, eyebrow, yellowButton } from "./pickers";
import { errorMessage } from "./messages";
import { useAvailability } from "./useAvailability";

type Outcome = null | "moved" | "cancelled";

export function ManageBooking({ token, initial }: { token: string; initial: ManageView }) {
  const [booking, setBooking] = useState(initial);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const host = booking.link.host.name.split(" ")[0];
  const [timezone, setTimezone] = useState(booking.timezone);
  useEffect(() => setTimezone(detectTimezone(booking.timezone)), [booking.timezone]);
  const [pickedStart, setPickedStart] = useState<string | null>(null);
  const [monthOpen, setMonthOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const base = `/api/book/manage/${token}`;
  const cancelled = booking.status === "Cancelled";
  const past = new Date(booking.end).getTime() <= Date.now();
  const canMove = booking.canReschedule && outcome === null;
  const canCancel = !cancelled && !past && outcome === null;

  const availability = useAvailability({
    load: (from, to) => (canMove ? fetchSlots(base, from, to) : Promise.resolve({ ok: false, error: "invalid" })),
    timezone,
    resetKey: booking.start,
  });

  const daySlots = useMemo(() => {
    const day = availability.activeDay;
    const list = day ? (availability.byDay.get(day) ?? []).filter((s) => !s.full) : [];
    return list.filter((s) => s.start !== booking.start);
  }, [availability.activeDay, availability.byDay, booking.start]);

  const currentOnDay = availability.activeDay === ymdIn(booking.start, timezone);
  const chips = useMemo(() => {
    const all = daySlots.map((s) => ({ start: s.start, current: false }));
    if (currentOnDay) all.push({ start: booking.start, current: true });
    return all.sort((a, b) => a.start.localeCompare(b.start));
  }, [daySlots, currentOnDay, booking.start]);

  const picked = pickedStart && daySlots.some((s) => s.start === pickedStart) ? pickedStart : null;

  const move = async () => {
    if (!picked) return;
    setBusy(true);
    setError(null);
    const res = await rescheduleBooking(token, picked);
    setBusy(false);
    if (!res.ok) {
      setError(errorMessage(res.error));
      if (res.error === "slot_taken" || res.error === "slot_unavailable") availability.reload();
      return;
    }
    setBooking(res.booking);
    setOutcome("moved");
    setPickedStart(null);
  };

  const cancel = async () => {
    setBusy(true);
    setError(null);
    const res = await cancelBooking(token, note);
    setBusy(false);
    if (!res.ok) return setError(errorMessage(res.error === "already_cancelled" ? "invalid" : res.error));
    setBooking(res.booking);
    setOutcome("cancelled");
  };

  const when = formatLong(booking.start, booking.end, timezone);
  const shell = (children: React.ReactNode) => (
    <GuestShell
      link={booking.link}
      hideWhere={cancelled || outcome === "cancelled"}
      timeCard={
        cancelled || outcome === "cancelled"
          ? undefined
          : { primary: formatShort(booking.start, timezone), secondary: `${booking.durationMin} min, ${zoneName(new Date(booking.start), timezone)}` }
      }
    >
      {children}
    </GuestShell>
  );

  if (cancelled || outcome === "cancelled") {
    return shell(
      <div className="flex max-w-[520px] flex-col gap-3">
        <GuestHeading
          title={outcome === "cancelled" ? "Your booking was cancelled" : "This booking was cancelled"}
          sub={
            outcome === "cancelled"
              ? `${host} and the calendar invite were updated. A new time can be picked from ${host}'s booking page.`
              : `The ${booking.link.title} booking with ${host} is no longer on the calendar.`
          }
        />
        <a href={`/book/${booking.link.host.handle ?? booking.link.host.id}`} className="w-fit font-os text-sm font-bold text-guest-link">
          {host}&apos;s booking page
        </a>
      </div>,
    );
  }

  if (past) {
    return shell(
      <GuestHeading title="This booking has already happened" sub={`${when}, with ${host}.`} />,
    );
  }

  return shell(
    <div className="flex max-w-[640px] flex-col gap-6">
      <GuestHeading
        title={`Your booking with ${host}`}
        sub={`${when}. Moving or cancelling it updates the calendar invite for you and ${host}.`}
      />
      {outcome === "moved" ? (
        <p role="status" className="rounded-xl bg-guest-open px-4 py-3 font-os text-sm font-bold text-guest-open-ink">
          The booking moved. A new calendar invite was sent to you and {host}.
        </p>
      ) : null}
      {canMove ? (
        <section className="flex flex-col gap-3.5 rounded-xl border border-os-container p-5" aria-label="New time">
          <div className="flex items-center justify-between gap-3">
            <span className={eyebrow}>New time</span>
            <TimezoneBar timezone={timezone} onChange={setTimezone} compact />
          </div>
          {availability.empty ? (
            <p className="font-os text-sm text-os-grey">{host} has no other open times right now.</p>
          ) : monthOpen ? (
            <MonthGrid
              month={availability.month}
              days={new Set(availability.days)}
              selected={availability.activeDay}
              today={availability.today}
              onSelect={(d) => {
                availability.selectDay(d);
                setPickedStart(null);
                setMonthOpen(false);
              }}
              onMonth={availability.goToMonth}
            />
          ) : (
            <DayStrip
              days={availability.days.slice(0, 14)}
              selected={availability.activeDay}
              onSelect={(d) => {
                availability.selectDay(d);
                setPickedStart(null);
              }}
              trailing={
                <button
                  type="button"
                  onClick={() => setMonthOpen(true)}
                  className="flex h-[60px] shrink-0 items-center rounded-lg border border-os-container px-4 font-os text-[13px] font-bold text-guest-ink"
                >
                  Month
                </button>
              }
            />
          )}
          <ul className="flex flex-wrap gap-2">
            {chips.map((chip) => (
              <li key={chip.start}>
                <button
                  type="button"
                  disabled={chip.current}
                  aria-pressed={chip.start === picked}
                  onClick={() => setPickedStart(chip.start)}
                  className={cn(
                    "h-[42px] rounded-lg border px-4 font-os text-sm font-bold",
                    chip.current
                      ? "border-dashed border-os-container font-normal text-os-muted"
                      : chip.start === picked
                        ? "border-guest-pick bg-guest-pick text-guest-on-pick"
                        : "border-os-container text-guest-ink hover:border-os-container-hi",
                  )}
                >
                  {formatTime(chip.start, timezone)}
                  {chip.current ? <span className="ml-2 text-xs font-normal">current</span> : null}
                </button>
              </li>
            ))}
          </ul>
          {availability.activeDay && picked ? (
            <div className="flex flex-wrap items-center gap-4">
              <button type="button" onClick={move} disabled={busy} className={yellowButton}>
                Move to {formatTime(picked, timezone)}
              </button>
              <span className="font-os text-[13px] text-os-grey">
                {dayHeading(availability.activeDay)}, {formatTime(picked, booking.link.host.timezone)} for {host}.
              </span>
            </div>
          ) : null}
        </section>
      ) : null}
      {canCancel ? (
        <section className="flex flex-col gap-3 rounded-xl bg-os-card p-5" aria-label="Cancel instead">
          <span className={eyebrow}>Cancel instead</span>
          <input
            aria-label={`Note for ${host}, optional`}
            placeholder={`Note for ${host} (optional)`}
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
            className="h-11 rounded-lg border border-os-container bg-guest-bg px-3.5 font-os text-sm text-os-fg outline-none placeholder:text-os-muted focus:border-guest-pick"
          />
          <button
            type="button"
            onClick={cancel}
            disabled={busy}
            className="h-[42px] w-fit rounded-lg border border-os-red px-[18px] font-os text-sm font-bold text-os-red disabled:opacity-50"
          >
            Cancel booking
          </button>
        </section>
      ) : null}
      <p role="alert" className="font-os text-[13px] font-bold text-os-red empty:hidden">
        {error}
      </p>
    </div>,
  );
}

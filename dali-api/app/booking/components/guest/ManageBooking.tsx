import { useEffect, useMemo, useState } from "react";
import { cancelBooking, fetchSlots, rescheduleBooking } from "~/booking/lib/guest-api";
import {
  detectTimezone,
  formatDayAt,
  formatLong,
  formatShort,
  formatTime,
  ymdIn,
  zoneName,
} from "~/booking/lib/guest-time";
import type { ManageView } from "~/booking/lib/types";
import { cn } from "~/lib/cn";
import { GuestHeading, GuestShell } from "./GuestShell";
import { DayStrip, MonthGrid, TimezoneBar, guestLink } from "./pickers";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useDialog } from "~/components/ui/dialog";
import { Notice } from "~/components/ui/Notice";
import { errorMessage } from "./messages";
import { useAvailability } from "./useAvailability";
import { TextInput } from "~/components/ui/TextInput";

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
  const dialog = useDialog();
  const cancelled = booking.status === "Cancelled";
  const past = new Date(booking.end).getTime() <= Date.now();
  const canMove = booking.canReschedule;
  const canCancel = !cancelled && !past;

  const availability = useAvailability({
    load: (from, to) => (canMove ? fetchSlots(base, from, to) : Promise.resolve({ ok: false, error: "invalid" })),
    timezone,
    maxDaysAhead: booking.link.maxDaysAhead,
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
    const ok = await dialog.confirm({
      title: `Cancel your booking with ${host}?`,
      description: "The time opens up again and the calendar invite is cancelled for you both.",
      confirmLabel: "Cancel booking",
      cancelLabel: "Keep booking",
      tone: "destructive",
    });
    if (!ok) return;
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
        <a href={`/book/${booking.link.host.handle ?? booking.link.host.id}`} className={cn(guestLink, "w-fit")}>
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
        <Notice tone="success">
          The booking moved. A new calendar invite was sent to you and {host}.
        </Notice>
      ) : null}
      {canMove ? (
        <section className="flex flex-col gap-3.5 rounded-os-card border border-border p-5" aria-label="New time">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-bold text-foreground">New time</span>
            <TimezoneBar timezone={timezone} onChange={setTimezone} compact />
          </div>
          {availability.empty ? (
            <p className="text-sm text-muted-foreground">{host} has no other open times right now.</p>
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
                  className={buttonClasses("secondary", "md", "h-[60px]")}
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
                    "h-10 rounded-lg px-4 text-sm font-semibold transition-colors",
                    chip.current
                      ? "border border-border bg-background font-normal text-muted-foreground dark:bg-card"
                      : chip.start === picked
                        ? "guest-day guest-day--picked"
                        : "border border-border text-os-accent-ink hover:border-os-container-hi hover:bg-os-card-hover",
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
              <Button onClick={move} pending={busy} className="h-10 px-5">
                Move to {formatTime(picked, timezone)}
              </Button>
              <span className="text-sm text-muted-foreground">
                {formatDayAt(picked, booking.link.host.timezone)} for {host}.
              </span>
            </div>
          ) : null}
        </section>
      ) : null}
      {canCancel ? (
        <section className="flex flex-col gap-3 rounded-os-card border border-border bg-background p-5 dark:bg-card" aria-label="Cancel instead">
          <span className="text-sm font-bold text-foreground">Cancel instead</span>
          <TextInput
            size="lg"
            aria-label={`Note for ${host}, optional`}
            placeholder={`Note for ${host} (optional)`}
            value={note}
            maxLength={500}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button variant="secondary" tone="danger" className="w-fit" onClick={cancel} pending={busy}>
            Cancel booking
          </Button>
        </section>
      ) : null}
      <p role="alert" className="text-sm font-semibold text-destructive empty:hidden">
        {error}
      </p>
    </div>,
  );
}

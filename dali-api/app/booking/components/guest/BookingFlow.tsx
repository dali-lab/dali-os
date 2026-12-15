import { useEffect, useMemo, useState } from "react";
import { fetchSlots } from "~/booking/lib/guest-api";
import type { GuestViewer } from "~/booking/lib/guest-types";
import {
  dayHeading,
  detectTimezone,
  formatShort,
  zoneName,
} from "~/booking/lib/guest-time";
import type { BookingErrorCode, PublicLinkView, Slot } from "~/booking/lib/types";
import { ConfirmedStep } from "./ConfirmedStep";
import { DetailsStep, type BookedResult } from "./DetailsStep";
import { GuestFooter, GuestHeading, GuestShell } from "./GuestShell";
import { DayStrip, MonthGrid, SlotRow, TimezoneBar, yellowButton } from "./pickers";
import { errorMessage } from "./messages";
import { useAvailability } from "./useAvailability";
import { NoTimes } from "./Unavailable";
import { cn } from "~/lib/cn";
import { Z } from "~/components/ui/z";

type Step = "pick" | "details" | "done";

function MembersOnlyGate({ hostName, signInHref, viewer }: { hostName: string; signInHref: string; viewer: GuestViewer }) {
  return (
    <>
      <GuestHeading
        title="This link is for DALI members"
        sub={
          viewer.signedIn
            ? `${viewer.name ?? "This account"} is signed in, but it isn't a member account, so ${hostName.split(" ")[0]}'s times stay hidden.`
            : `Signing in with a DALI account shows ${hostName.split(" ")[0]}'s open times.`
        }
      />
      {viewer.signedIn ? null : (
        <a href={signInHref} className={`${yellowButton} mt-6 w-fit`}>
          Sign in
        </a>
      )}
    </>
  );
}

export function BookingFlow({
  link,
  viewer,
  handle,
  signInHref,
}: {
  link: PublicLinkView;
  viewer: GuestViewer;
  handle: string;
  signInHref: string;
}) {
  const base = `/api/book/${handle}/${link.slug}`;
  const host = link.host.name.split(" ")[0];
  const officeHours = link.kind === "OfficeHours";
  const [duration, setDuration] = useState(link.durations[0]);
  const [timezone, setTimezone] = useState(link.host.timezone);
  useEffect(() => setTimezone(detectTimezone(link.host.timezone)), [link.host.timezone]);
  const [step, setStep] = useState<Step>("pick");
  const [slotStart, setSlotStart] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [booked, setBooked] = useState<BookedResult | null>(null);
  const [monthOpen, setMonthOpen] = useState(false);

  const blocked = link.audience === "MembersOnly" && !viewer.isMember;
  const availability = useAvailability({
    load: (from, to) => (blocked ? Promise.resolve({ ok: false, error: "members_only" }) : fetchSlots(base, from, to, duration)),
    timezone,
    resetKey: duration,
  });

  const daySlots = useMemo(
    () => (availability.activeDay ? (availability.byDay.get(availability.activeDay) ?? []) : []),
    [availability.activeDay, availability.byDay],
  );
  const selected = daySlots.find((s) => s.start === slotStart && !s.full) ?? null;
  const zone = zoneName(new Date(), timezone);

  const goDetails = () => {
    if (!selected) return;
    setNotice(null);
    setStep("details");
  };

  const onLost = (error: BookingErrorCode) => {
    setNotice(errorMessage(error));
    setSlotStart(null);
    setStep("pick");
    availability.reload();
  };

  const chips = { options: link.durations, value: duration, onChange: step === "pick" && link.durations.length > 1 ? setDuration : undefined };

  if (step === "done" && booked) {
    const b = booked.booking;
    return (
      <GuestShell
        link={link}
        timeCard={{ primary: formatShort(b.start, b.timezone), secondary: `${b.durationMin} min, ${zoneName(new Date(b.start), b.timezone)}` }}
      >
        <ConfirmedStep
          booking={b}
          email={booked.email}
          note={booked.note}
          hostFirstName={host}
          manageToken={booked.manageToken}
        />
      </GuestShell>
    );
  }

  if (step === "details" && selected) {
    return (
      <GuestShell
        link={link}
        timeCard={{ primary: formatShort(selected.start, timezone), secondary: `${duration} min, ${zone}` }}
      >
        <DetailsStep
          base={base}
          hostName={link.host.name}
          slotStart={selected.start}
          durationMin={duration}
          timezone={timezone}
          viewer={viewer}
          signInHref={signInHref}
          onBack={() => setStep("pick")}
          onBooked={(result: BookedResult) => {
            setBooked(result);
            setStep("done");
          }}
          onLostSlot={onLost}
        />
      </GuestShell>
    );
  }

  const nextButton = (
    <button type="button" onClick={goDetails} className={cn(yellowButton, "hidden md:inline-flex")}>
      Next
    </button>
  );

  return (
    <GuestShell link={link} chips={chips}>
      {blocked ? (
        <MembersOnlyGate hostName={link.host.name} signInHref={signInHref} viewer={viewer} />
      ) : availability.empty ? (
        <NoTimes hostName={link.host.name} title={link.title} />
      ) : (
        <>
          <GuestHeading
            title={officeHours ? `${host}'s office hours` : `${host}'s open times`}
            sub={
              officeHours
                ? `Up to ${link.seats} people share each time. Guests don't see who else booked.`
                : `Booking sends a calendar invite to you and ${host}.`
            }
          />
          {notice ? (
            <p role="alert" className="mt-4 font-os text-[13px] font-bold text-os-red">
              {notice}
            </p>
          ) : null}
          <div className="mt-6 flex flex-col gap-6 md:mt-9 md:flex-row md:gap-14">
            <div className={cn("flex flex-col gap-3", monthOpen ? "block" : "md:block")}>
              <div className={monthOpen ? "block" : "hidden md:block"}>
                <MonthGrid
                  month={availability.month}
                  days={new Set(availability.days)}
                  selected={availability.activeDay}
                  today={availability.today}
                  onSelect={(d) => {
                    availability.selectDay(d);
                    setSlotStart(null);
                  }}
                  onMonth={availability.goToMonth}
                />
              </div>
              <div className={cn("flex items-start justify-between gap-3", monthOpen ? "hidden" : "md:hidden")}>
                <div className="min-w-0 flex-1">
                  <DayStrip
                    days={availability.days.slice(0, 14)}
                    selected={availability.activeDay}
                    onSelect={(d) => {
                      availability.selectDay(d);
                      setSlotStart(null);
                    }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMonthOpen((v) => !v)}
                className="w-fit font-os text-sm font-bold text-guest-link md:hidden"
              >
                {monthOpen ? "Days" : "Month"}
              </button>
            </div>
            <div className="flex flex-col gap-2.5 md:w-[340px] md:shrink-0">
              {availability.activeDay ? (
                <h3 className="font-heading text-[22px] font-bold leading-7 text-guest-ink">{dayHeading(availability.activeDay)}</h3>
              ) : null}
              <TimezoneBar timezone={timezone} onChange={setTimezone} />
              {!availability.ready ? (
                <p className="font-os text-sm text-os-grey" role="status">
                  Loading open times
                </p>
              ) : null}
              {availability.failed ? (
                <p role="alert" className="font-os text-sm text-os-red">
                  Open times could not be loaded. Reloading the page usually fixes this.
                </p>
              ) : null}
              <ul data-testid="slot-list" className="flex flex-col gap-2.5 md:max-h-[308px] md:overflow-y-auto md:pr-1">
                {daySlots.map((slot: Slot) => (
                  <li key={slot.start}>
                    <SlotRow
                      slot={slot}
                      guestTimezone={timezone}
                      hostTimezone={link.host.timezone}
                      hostName={link.host.name}
                      officeHours={officeHours}
                      selected={selected?.start === slot.start}
                      onSelect={(s) => setSlotStart(s.start)}
                      action={nextButton}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <GuestFooter
            left={viewer.signedIn ? `Signed in as ${viewer.name}, so booking needs no email code.` : "The next step asks for your name and email."}
            right={
              link.audience === "MembersOnly" ? (
                "This link is for DALI members only."
              ) : viewer.signedIn ? null : (
                <>
                  DALI members who{" "}
                  <a href={signInHref} className="font-bold text-guest-link">
                    sign in
                  </a>{" "}
                  can book without an email code.
                </>
              )
            }
          />
          {selected ? (
            <div className={`fixed inset-x-0 bottom-0 ${Z.sticky} flex items-center justify-between gap-3 border-t border-os-well bg-guest-bg px-5 py-3.5 md:hidden`}>
              <div className="flex flex-col">
                <span className="font-os text-sm font-bold text-guest-ink">{formatShort(selected.start, timezone)}</span>
                <span className="font-os text-xs text-os-grey">
                  {duration} min, {zone}
                </span>
              </div>
              <button type="button" onClick={goDetails} className={yellowButton}>
                Next
              </button>
            </div>
          ) : null}
        </>
      )}
    </GuestShell>
  );
}


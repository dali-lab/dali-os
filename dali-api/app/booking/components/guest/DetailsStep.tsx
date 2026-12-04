import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { holdSlot, resendCode, verifyCode } from "~/booking/lib/guest-api";
import { formatTime } from "~/booking/lib/guest-time";
import { CODE_LENGTH, MAX_NOTE_LENGTH, type BookingErrorCode, type ManageView } from "~/booking/lib/types";
import type { GuestViewer } from "~/booking/lib/guest-types";
import { CodeInput } from "~/components/ui/CodeInput";
import { BACK_TO_TIMES, errorMessage } from "./messages";
import { GuestFooter, GuestHeading } from "./GuestShell";
import { eyebrow, yellowButton } from "./pickers";

const field =
  "h-[44px] w-full rounded-lg border border-os-container bg-guest-bg px-3.5 font-os text-[15px] text-os-fg outline-none placeholder:text-os-muted focus:border-guest-pick read-only:bg-os-card read-only:text-os-grey";

export type BookedResult = { booking: ManageView; email: string; note: string; manageToken?: string };

export function DetailsStep({
  base,
  hostName,
  slotStart,
  durationMin,
  timezone,
  viewer,
  signInHref,
  onBack,
  onBooked,
  onLostSlot,
}: {
  base: string;
  hostName: string;
  slotStart: string;
  durationMin: number;
  timezone: string;
  viewer: GuestViewer;
  signInHref: string;
  onBack: () => void;
  onBooked: (result: BookedResult) => void;
  onLostSlot: (error: BookingErrorCode) => void;
}) {
  const host = hostName.split(" ")[0];
  const [name, setName] = useState(viewer.name ?? "");
  const [email, setEmail] = useState(viewer.email ?? "");
  const [note, setNote] = useState("");
  const [held, setHeld] = useState<{ bookingId: string } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [codeInvalid, setCodeInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  const time = formatTime(slotStart, timezone);
  const locked = viewer.signedIn;

  const fail = (code: BookingErrorCode, attemptsLeft?: number) => {
    if (BACK_TO_TIMES.includes(code)) return onLostSlot(code);
    setError(errorMessage(code, attemptsLeft));
  };

  const submitForm = async () => {
    setBusy(true);
    setError(null);
    const res = await holdSlot(base, {
      start: slotStart,
      durationMin,
      name: locked ? undefined : name.trim(),
      email: locked ? undefined : email.trim(),
      note: note.trim() || null,
      timezone,
    });
    setBusy(false);
    if (!res.ok) return fail(res.error);
    if (res.needsCode) return setHeld({ bookingId: res.bookingId });
    if (res.booking) {
      onBooked({
        booking: res.booking,
        email: viewer.email ?? email,
        note: note.trim(),
        manageToken: (res as { manageToken?: string }).manageToken,
      });
    }
  };

  const submitCode = async () => {
    if (!held || code.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    setCodeInvalid(false);
    const res = await verifyCode(base, held.bookingId, code);
    setBusy(false);
    if (res.ok) {
      return onBooked({
        booking: res.booking,
        email,
        note: note.trim(),
        manageToken: (res as { manageToken?: string }).manageToken,
      });
    }
    if (res.error === "bad_code" || res.error === "too_many_attempts" || res.error === "code_expired") {
      setCodeInvalid(true);
      setCode("");
    }
    fail(res.error, res.attemptsLeft);
  };

  const resend = async () => {
    if (!held) return;
    setError(null);
    setCodeInvalid(false);
    const res = await resendCode(base, held.bookingId);
    if (res.ok) {
      setResent(true);
      setCode("");
    } else if (res.error) fail(res.error);
  };

  const ready = locked || (name.trim().length > 0 && /^\S+@\S+\.\S+$/.test(email.trim()));

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <button type="button" onClick={onBack} className="flex w-fit items-center gap-1 font-os text-[13px] font-bold text-guest-link">
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to times
        </button>
        <GuestHeading title="Your details" sub={`${host} sees your name, email and note with the booking.`} />
      </div>
      <form
        className="mt-6 flex max-w-[520px] flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          void (held ? submitCode() : submitForm());
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 font-os text-[13px] font-bold text-os-fg">
            Name
            <input
              className={field}
              value={name}
              readOnly={locked || held !== null}
              required
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 font-os text-[13px] font-bold text-os-fg">
            Email
            <input
              className={field}
              type="email"
              value={email}
              readOnly={locked || held !== null}
              required
              autoComplete="email"
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="booking-note" className="font-os text-[13px] font-bold text-os-fg">
            Note for {host} <span className="ml-1 font-normal text-os-muted">Optional</span>
          </label>
          <textarea
            id="booking-note"
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            readOnly={held !== null}
            onChange={(e) => setNote(e.target.value)}
            className={`${field} h-auto resize-none py-3 leading-[22px]`}
          />
          <p className="font-os text-xs text-os-grey">A few words about the topic help {host} prepare.</p>
        </div>
        {held ? (
          <div className="flex flex-col gap-3 rounded-xl bg-os-card p-[18px]">
            <div className={eyebrow}>Email code</div>
            <p className="font-os text-sm leading-5 text-os-grey">
              A 6-digit code was sent to {email}. {host}&apos;s {time} time is held for you for 10 minutes.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CodeInput tone="guest" length={CODE_LENGTH} value={code} onChange={setCode} invalid={codeInvalid} disabled={busy} />
              <button type="button" onClick={resend} className="font-os text-[13px] font-bold text-guest-link">
                Send a new code
              </button>
            </div>
            <p role="status" aria-live="polite" className="min-h-[18px] font-os text-[13px] text-os-grey">
              {resent && !error ? "A new code was sent." : ""}
            </p>
          </div>
        ) : null}
        <p role="alert" aria-live="assertive" className="font-os text-[13px] font-bold text-os-red empty:hidden">
          {error}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            className={yellowButton}
            disabled={busy || !ready || (held !== null && code.length !== CODE_LENGTH)}
          >
            {held || locked ? `Book ${time}` : "Next"}
          </button>
          {held ? <span className="font-os text-[13px] text-os-grey">Booking finishes once the code is in.</span> : null}
        </div>
      </form>
      <GuestFooter
        right={
          locked ? null : (
            <>
              DALI members who{" "}
              <a href={signInHref} className="font-bold text-guest-link">
                sign in
              </a>{" "}
              can book without an email code.
            </>
          )
        }
        left={locked ? `Signed in as ${viewer.name}, so booking needs no email code.` : null}
      />
    </>
  );
}

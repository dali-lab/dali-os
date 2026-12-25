import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { holdSlot, resendCode, verifyCode } from "~/booking/lib/guest-api";
import { formatTime } from "~/booking/lib/guest-time";
import { CODE_LENGTH, MAX_NOTE_LENGTH, type BookingErrorCode, type ManageView } from "~/booking/lib/types";
import type { GuestViewer } from "~/booking/lib/guest-types";
import { CodeInput } from "~/components/ui/CodeInput";
import { BACK_TO_TIMES, errorMessage } from "./messages";
import { GuestFooter, GuestHeading } from "./GuestShell";
import { guestLink } from "./pickers";
import { Button } from "~/components/ui/Button";
import { cn } from "~/lib/cn";
import { TextInput } from "~/components/ui/TextInput";
import { TextArea } from "~/components/ui/TextArea";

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
        <button type="button" onClick={onBack} className={cn(guestLink, "flex w-fit items-center gap-1")}>
          <ChevronLeft className="size-icon-sm" aria-hidden="true" />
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
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            Name
            <TextInput
              size="lg"
              value={name}
              readOnly={locked || held !== null}
              required
              autoComplete="name"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            Email
            <TextInput
              size="lg"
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
          <label htmlFor="booking-note" className="text-sm font-semibold text-foreground">
            Note for {host} <span className="ml-1 font-normal text-muted-foreground">Optional</span>
          </label>
          <TextArea
            id="booking-note"
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            readOnly={held !== null}
            onChange={(e) => setNote(e.target.value)}
            resize="none"
            className="h-auto"
          />
          <p className="text-xs text-muted-foreground">A few words about the topic help {host} prepare.</p>
        </div>
        {held ? (
          <div className="flex flex-col gap-3 rounded-os-card border border-border bg-background p-[18px] dark:bg-card">
            <div className="text-sm font-bold text-foreground">Email code</div>
            <p className="text-sm text-muted-foreground">
              A 6-digit code was sent to {email}. {host}&apos;s {time} time is held for you for 10 minutes.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CodeInput length={CODE_LENGTH} value={code} onChange={setCode} invalid={codeInvalid} disabled={busy} />
              <button type="button" onClick={resend} className={guestLink}>
                Send a new code
              </button>
            </div>
            <p role="status" aria-live="polite" className="min-h-[18px] text-sm text-muted-foreground">
              {resent && !error ? "A new code was sent." : ""}
            </p>
          </div>
        ) : null}
        <p role="alert" aria-live="assertive" className="text-sm font-semibold text-destructive empty:hidden">
          {error}
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Button
            type="submit"
            className="h-10 px-5 max-sm:w-full"
            pending={busy}
            disabled={!ready || (held !== null && code.length !== CODE_LENGTH)}
          >
            {held || locked ? `Book ${time}` : "Next"}
          </Button>
          {held ? <span className="text-sm text-muted-foreground">Booking finishes once the code is in.</span> : null}
        </div>
      </form>
      <GuestFooter
        right={
          locked ? null : (
            <>
              DALI members who{" "}
              <a href={signInHref} className={guestLink}>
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

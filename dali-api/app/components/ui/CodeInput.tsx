import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { cn } from "~/lib/cn";

const TONES = {
  auth: {
    group: "flex justify-between gap-2",
    box: "w-full min-w-0 text-center outline-none transition-[border-color,box-shadow,background-color] duration-150 motion-safe:animate-auth-digit h-12 rounded-lg border bg-os-well font-os text-lg font-bold tabular-nums text-foreground focus:border-os-accent focus:ring-2 focus:ring-os-accent/25 disabled:opacity-60",
    invalid: "border-[color-mix(in_srgb,var(--os-danger-ink)_60%,transparent)]",
    filled: "border-os-container-hi",
    empty: "border-os-container hover:border-os-container-hi",
  },
  guest: {
    group: "flex gap-2",
    box: "h-[52px] w-11 rounded-lg border bg-guest-bg text-center font-os text-[22px] font-bold text-guest-ink outline-none focus:border-2 focus:border-guest-pick",
    invalid: "border-os-red",
    filled: "border-os-container",
    empty: "border-os-container",
  },
} as const;

/** One-digit boxes for a one-time code. Controlled with `value`/`onChange`, or self-held with `name` so the surrounding form posts the joined code. Typing advances, Backspace retreats, paste and OTP autofill fill the row. `tone` picks the sign-in or booking look. */
export function CodeInput({
  length = 6,
  value: controlled,
  onChange,
  onComplete,
  name,
  invalid,
  disabled,
  autoFocus,
  submitOnComplete,
  tone = "auth",
}: {
  length?: number;
  value?: string;
  onChange?: (code: string) => void;
  onComplete?: (code: string) => void;
  name?: string;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Submit the surrounding form once every box is filled. */
  submitOnComplete?: boolean;
  tone?: keyof typeof TONES;
}) {
  const [inner, setInner] = useState("");
  const value = controlled ?? inner;
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const t = TONES[tone];
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  useEffect(() => {
    if (autoFocus) refs.current[0]?.focus();
  }, [autoFocus]);

  const update = (next: string) => {
    if (controlled === undefined) setInner(next);
    onChange?.(next);
    if (next.length === length && next !== value) {
      onComplete?.(next);
      // Let React commit the hidden input's value before the form reads it.
      if (submitOnComplete) requestAnimationFrame(() => refs.current[0]?.form?.requestSubmit());
    }
  };

  const fill = (digits: string, from: number) => {
    const chars = value.padEnd(length, " ").split("");
    digits.split("").forEach((d, k) => {
      if (from + k < length) chars[from + k] = d;
    });
    update(chars.join("").replace(/ /g, "").slice(0, length));
    focus(from + digits.length);
  };

  const onInput = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (digits) fill(digits.length > 1 ? digits.slice(0, length) : digits, digits.length > 1 ? 0 : i);
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const target = value[i] ? i : i - 1;
      if (target < 0) return;
      update(value.slice(0, target) + value.slice(target + 1));
      focus(target);
    } else if (e.key === "ArrowLeft") focus(i - 1);
    else if (e.key === "ArrowRight") focus(i + 1);
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
    if (digits) fill(digits, 0);
  };

  return (
    <div className={t.group} role="group" aria-label={`${length}-digit code`}>
      {name && <input type="hidden" name={name} value={value} />}
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={length}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid || undefined}
          value={value[i] ?? ""}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKey(i, e)}
          onPaste={onPaste}
          onFocus={(e) => e.target.select()}
          style={tone === "auth" ? { animationDelay: `${80 + i * 35}ms` } : undefined}
          className={cn(t.box, invalid ? t.invalid : value[i] ? t.filled : t.empty)}
        />
      ))}
    </div>
  );
}

import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { cn } from "~/lib/cn";
import { CODE_LENGTH } from "~/booking/lib/types";

export function CodeBoxes({
  value,
  onChange,
  invalid,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const focus = (i: number) => refs.current[Math.max(0, Math.min(CODE_LENGTH - 1, i))]?.focus();

  const fill = (digits: string, from: number) => {
    const chars = value.padEnd(CODE_LENGTH, " ").split("");
    digits.split("").forEach((d, k) => {
      if (from + k < CODE_LENGTH) chars[from + k] = d;
    });
    const next = chars.join("").replace(/ /g, "").slice(0, CODE_LENGTH);
    onChange(next);
    focus(from + digits.length);
  };

  const onInput = (i: number, raw: string) => {
    const digits = raw.replace(/\D/g, "");
    if (digits) fill(digits.length > 1 ? digits.slice(0, CODE_LENGTH) : digits, digits.length > 1 ? 0 : i);
  };

  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const target = value[i] ? i : i - 1;
      if (target < 0) return;
      onChange(value.slice(0, target) + value.slice(target + 1));
      focus(target);
    } else if (e.key === "ArrowLeft") focus(i - 1);
    else if (e.key === "ArrowRight") focus(i + 1);
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, CODE_LENGTH);
    if (digits) fill(digits, 0);
  };

  return (
    <div className="flex gap-2" role="group" aria-label="6-digit code">
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={CODE_LENGTH}
          disabled={disabled}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid ? true : undefined}
          value={value[i] ?? ""}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKey(i, e)}
          onPaste={onPaste}
          onFocus={(e) => e.target.select()}
          className={cn(
            "h-[52px] w-11 rounded-lg border bg-guest-bg text-center font-os text-[22px] font-bold text-guest-ink outline-none focus:border-2 focus:border-guest-pick",
            invalid ? "border-os-red" : "border-os-container",
          )}
        />
      ))}
    </div>
  );
}

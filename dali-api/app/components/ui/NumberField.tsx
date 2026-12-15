import { useEffect, useState } from "react";
import { cn } from "~/lib/cn";
import { TextInput } from "./TextInput";

const decimalsOf = (step: number | undefined) => {
  if (step === undefined || Number.isInteger(step)) return 0;
  return (String(step).split(".")[1] ?? "").length;
};

/** A small whole-number or decimal box. Controlled mode (`value` + `onCommit`) applies on Enter or blur; with `name` and `defaultValue` it posts with a form instead. Escape puts the old value back. */
export function NumberField({
  label,
  ariaLabel,
  value,
  defaultValue,
  onCommit,
  name,
  id,
  required,
  min,
  max,
  step,
  decimals,
  disabled = false,
  className,
}: {
  label?: string;
  ariaLabel?: string;
  value?: number;
  defaultValue?: number;
  onCommit?: (value: number) => void;
  name?: string;
  id?: string;
  required?: boolean;
  min?: number;
  max?: number;
  /** A fractional step (0.25) turns on decimals instead of rounding to whole numbers. */
  step?: number;
  /** Digits kept after the point; defaults to what `step` implies. */
  decimals?: number;
  disabled?: boolean;
  className?: string;
}) {
  const places = decimals ?? decimalsOf(step);
  const round = (n: number) => Number(n.toFixed(places));
  const format = (n: number) => String(round(n));
  const controlled = value !== undefined;
  const [committed, setCommitted] = useState(defaultValue);
  const current = controlled ? value : committed;
  const text = current === undefined ? "" : format(current);
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);

  const normalize = (raw: string): number | null => {
    const parsed = Number(raw.trim().replace("−", "-"));
    if (raw.trim() === "" || !Number.isFinite(parsed)) return null;
    return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, round(parsed)));
  };

  const commit = (raw: string) => {
    const next = normalize(raw);
    if (next === null) {
      if (!controlled && !required && raw.trim() === "") {
        setCommitted(undefined);
        return setDraft("");
      }
      return setDraft(text);
    }
    setDraft(format(next));
    if (next === current) return;
    if (!controlled) setCommitted(next);
    onCommit?.(next);
  };

  const formMode = Boolean(name) && !controlled;
  const aria = ariaLabel ?? label;

  return (
    <label className={cn("flex min-w-0 items-center gap-1.5 rounded-lg border border-os-container px-2 py-1 text-sm focus-within:border-os-accent", disabled && "opacity-60", className)}>
      {label && <span className="w-3 shrink-0 text-xs text-os-grey">{label}</span>}
      <TextInput
        variant="bare"
        id={id}
        name={name}
        required={required}
        inputMode={places > 0 ? "decimal" : "numeric"}
        aria-label={aria}
        disabled={disabled}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            const next = normalize(e.currentTarget.value);
            if (formMode && (next !== null || !e.currentTarget.value.trim())) {
              if (next !== null) e.currentTarget.value = format(next);
              return;
            }
            e.currentTarget.blur();
            e.preventDefault();
          } else if (e.key === "Escape") setDraft(text);
        }}
        className="flex-1 tabular-nums text-foreground"
      />
    </label>
  );
}

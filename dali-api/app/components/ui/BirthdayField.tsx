import { useEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";
import { birthdayLongLabel, birthdayTextToIso, formatBirthdayDigits, isoToBirthdayText } from "~/lib/birthday";
import { TextInput } from "./TextInput";

export interface BirthdayFieldProps {
  value?: string;
  defaultValue?: string;
  onChange?: (iso: string) => void;
  onInvalidChange?: (invalid: boolean) => void;
  error?: string;
  name?: string;
  id?: string;
  ariaLabel?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

export function BirthdayField({
  value,
  defaultValue,
  onChange,
  onInvalidChange,
  error,
  name,
  id,
  ariaLabel = "Birthday",
  required,
  disabled,
  className,
}: BirthdayFieldProps) {
  const [text, setText] = useState(() => isoToBirthdayText(value ?? defaultValue));
  const [syncedValue, setSyncedValue] = useState(value);
  if (value !== undefined && value !== syncedValue) {
    setSyncedValue(value);
    if (value !== (birthdayTextToIso(text) ?? "")) setText(isoToBirthdayText(value));
  }

  const iso = birthdayTextToIso(text);
  const complete = text.replace(/\D/g, "").length === 8;
  const invalid = (complete && !iso) || Boolean(error);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.setCustomValidity(text && !iso ? "A full date is needed, as MM/DD/YYYY." : "");
  }, [text, iso]);

  function update(raw: string, atEnd: boolean) {
    const parsed = birthdayTextToIso(raw);
    const next = !atEnd ? raw : parsed ? isoToBirthdayText(parsed) : formatBirthdayDigits(raw);
    setText(next);
    onChange?.(birthdayTextToIso(next) ?? "");
    onInvalidChange?.(next !== "" && !birthdayTextToIso(next));
  }

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <TextInput
        ref={inputRef}
        id={id}
        value={text}
        onChange={(e) => update(e.target.value, e.target.selectionStart === e.target.value.length)}
        onBlur={() => iso && setText(isoToBirthdayText(iso))}
        inputMode="numeric"
        autoComplete="bday"
        placeholder="MM/DD/YYYY"
        maxLength={10}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        invalid={invalid}
        required={required}
        disabled={disabled}
      />
      {name && <input type="hidden" name={name} value={iso ?? ""} />}
      {iso && <p className="text-sm text-muted-foreground">{birthdayLongLabel(iso)}</p>}
      {invalid && (
        <p role="alert" className="text-sm text-destructive">
          {error ?? "Not a valid date."}
        </p>
      )}
    </div>
  );
}

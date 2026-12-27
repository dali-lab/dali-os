import { isComposing } from "~/components/ui/composing";
import { useEffect, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent } from "react";
import { TextInput } from "./TextInput";
import { TextArea } from "./TextArea";
import type { FieldSize } from "./field-styles";

/** A text field that looks like text (`bare`, or `quiet` to show a border on hover and focus) that saves on Enter or blur and puts the old value back on Escape. */
export function InlineEdit({
  id,
  variant = "bare",
  size,
  value,
  onSave,
  onCancel,
  onSettled,
  ariaLabel,
  placeholder,
  className,
  maxLength,
  autoFocus,
  selectOnFocus,
  allowEmpty = false,
  fit = false,
  disabled,
  multiline = false,
}: {
  id?: string;
  variant?: "bare" | "quiet";
  /** For the quiet look: "sm" beside small controls. */
  size?: FieldSize;
  value: string;
  onSave: (value: string) => void;
  onCancel?: () => void;
  /** The field lost focus, after a save or a cancel. */
  onSettled?: () => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  maxLength?: number;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  /** Save an empty value instead of reverting to the old one. */
  allowEmpty?: boolean;
  /** Size the field to its text. */
  fit?: boolean;
  disabled?: boolean;
  /** Wraps long text onto more lines; still one line of content, saved on Enter. */
  multiline?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const settled = useRef(false);
  useEffect(() => setDraft(value), [value]);

  const commit = () => {
    const next = draft.trim();
    if (next === value || (!next && !allowEmpty)) setDraft(value);
    else onSave(next);
  };

  const onFocus = (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    settled.current = false;
    if (selectOnFocus) e.currentTarget.select();
  };
  const onBlur = () => {
    if (!settled.current) {
      settled.current = true;
      commit();
    }
    onSettled?.();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (isComposing(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!settled.current) {
        settled.current = true;
        commit();
      }
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      settled.current = true;
      setDraft(value);
      onCancel?.();
      e.currentTarget.blur();
    }
  };

  if (multiline) {
    return (
      <TextArea
        id={id}
        variant={variant}
        size={size}
        aria-label={ariaLabel}
        value={draft}
        placeholder={placeholder}
        maxLength={maxLength}
        autoFocus={autoFocus}
        disabled={disabled}
        autosize
        rows={1}
        className={className}
        onChange={(e) => setDraft(e.target.value.replace(/[\r\n]+/g, " "))}
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      />
    );
  }

  return (
    <TextInput
      id={id}
      variant={variant}
      size={size}
      aria-label={ariaLabel}
      value={draft}
      placeholder={placeholder}
      maxLength={maxLength}
      autoFocus={autoFocus}
      disabled={disabled}
      chars={fit ? Math.max(draft.length, 8) : undefined}
      className={className}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    />
  );
}

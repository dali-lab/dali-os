import { isComposing } from "~/components/ui/composing";
import { forwardRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "~/lib/cn";
import { TextArea } from "./TextArea";

/** An autosizing message box: Enter sends, Shift+Enter adds a line. `submitKey="mod-enter"` sends on Cmd or Ctrl+Enter instead. */
export const Composer = forwardRef<
  HTMLTextAreaElement,
  {
    name?: string;
    value?: string;
    defaultValue?: string;
    onChange?: (value: string) => void;
    /** Without it, Enter submits the enclosing form. */
    onSubmit?: (value: string) => void;
    ariaLabel: string;
    placeholder?: string;
    disabled?: boolean;
    submitting?: boolean;
    maxRows?: number;
    maxLength?: number;
    autoFocus?: boolean;
    submitKey?: "enter" | "mod-enter";
    trailing?: ReactNode;
    className?: string;
    textareaClassName?: string;
  }
>(function Composer(
  { name, value, defaultValue, onChange, onSubmit, ariaLabel, placeholder, disabled, submitting, maxRows = 8, maxLength, autoFocus, submitKey = "enter", trailing, className, textareaClassName },
  ref,
) {
  const submit = (el: HTMLTextAreaElement) => {
    if (disabled || submitting || !el.value.trim()) return;
    if (onSubmit) onSubmit(el.value);
    else el.form?.requestSubmit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || isComposing(e)) return;
    const send = submitKey === "mod-enter" ? e.metaKey || e.ctrlKey : !e.shiftKey;
    if (!send) return;
    e.preventDefault();
    submit(e.currentTarget);
  };

  return (
    <div
      className={cn(
        "flex items-end gap-2.5 rounded-os-card border py-2.5 pl-4 pr-2.5 transition-colors",
        disabled ? "border-os-well bg-card" : "border-border bg-os-field focus-within:border-ring focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-os-focus)_25%,transparent)]",
        className,
      )}
    >
      <TextArea
        ref={ref}
        variant="bare"
        autosize
        rows={1}
        maxRows={maxRows}
        name={name}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        onKeyDown={onKeyDown}
        disabled={disabled}
        maxLength={maxLength}
        autoFocus={autoFocus}
        aria-label={ariaLabel}
        placeholder={placeholder}
        className={cn("my-[5px] flex-1 text-sm text-foreground", textareaClassName)}
      />
      {trailing}
    </div>
  );
});

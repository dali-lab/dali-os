import { type InputHTMLAttributes, type Ref } from "react";
import { cn } from "~/lib/cn";
import { useOsChrome } from "~/components/os-chrome";
import { TextInput } from "./TextInput";
import { TextArea } from "./TextArea";

/** A labelled text input or textarea. Controlled via `value`/`onChange`, or uncontrolled via `name`/`defaultValue` inside a form. */
export function FormField({
  label,
  labelHidden = false,
  value,
  onChange,
  name,
  id,
  defaultValue,
  required,
  type = "text",
  placeholder,
  hint,
  multiline = false,
  rows = 3,
  mono = false,
  onKeyDown,
  maxLength,
  autoFocus,
  disabled,
  readOnly,
  autoComplete,
  inputMode,
  min,
  max,
  step,
  invalid,
  onBlur,
  className,
  inputRef,
}: {
  label: string;
  labelHidden?: boolean;
  value?: string;
  onChange?: (value: string) => void;
  name?: string;
  id?: string;
  defaultValue?: string;
  required?: boolean;
  type?: "text" | "email" | "url" | "number" | "password" | "tel";
  placeholder?: string;
  hint?: string;
  multiline?: boolean;
  rows?: number;
  mono?: boolean;
  onKeyDown?(e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void;
  maxLength?: number;
  autoFocus?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoComplete?: string;
  inputMode?: InputHTMLAttributes<HTMLInputElement>["inputMode"];
  min?: number | string;
  max?: number | string;
  step?: number | string;
  invalid?: boolean;
  onBlur?: () => void;
  className?: string;
  inputRef?: Ref<HTMLInputElement | HTMLTextAreaElement>;
}) {
  const { fieldLabel } = useOsChrome();
  const shared = {
    name,
    id,
    required,
    placeholder,
    maxLength,
    autoFocus,
    disabled,
    readOnly,
    autoComplete,
    onKeyDown,
    invalid,
    mono,
    onBlur,
    ...(onChange ? { value: value ?? "", onChange: (e: { target: { value: string } }) => onChange(e.target.value) } : { defaultValue }),
  };
  return (
    <label className={cn(fieldLabel, className)}>
      <span className={labelHidden ? "sr-only" : undefined}>{label}</span>
      {multiline ? (
        <TextArea ref={inputRef as Ref<HTMLTextAreaElement>} rows={rows} spellCheck={!mono} className="leading-6" {...shared} />
      ) : (
        <TextInput ref={inputRef as Ref<HTMLInputElement>} type={type} inputMode={inputMode} min={min} max={max} step={step} {...shared} />
      )}
      {hint && <span className="text-xs text-os-muted">{hint}</span>}
    </label>
  );
}

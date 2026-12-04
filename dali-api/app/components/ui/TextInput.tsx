import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "~/lib/cn";
import { fieldClass, type FieldSize, type FieldVariant } from "./field-styles";

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  size?: FieldSize;
  invalid?: boolean;
  mono?: boolean;
  align?: "left" | "right";
  variant?: FieldVariant;
  /** Native `size` attribute (width in characters), for inputs that hug their text. */
  chars?: number;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { size = "md", invalid, mono, align, variant = "field", chars, type = "text", className, ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      type={type}
      size={chars}
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      className={cn(fieldClass({ variant, size, invalid, mono, align }), className)}
      {...props}
    />
  );
});

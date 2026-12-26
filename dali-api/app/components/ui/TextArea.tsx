import { forwardRef, useEffect, useLayoutEffect, useRef, type CSSProperties, type TextareaHTMLAttributes } from "react";
import { cn } from "~/lib/cn";
import { fieldClass, mergeRefs, type FieldSize, type FieldVariant } from "./field-styles";

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  size?: FieldSize;
  invalid?: boolean;
  mono?: boolean;
  align?: "left" | "right";
  variant?: FieldVariant;
  resize?: "none" | "vertical" | "both";
  /** Grow with the content up to `maxRows`. */
  autosize?: boolean;
  maxRows?: number;
}

const PAD: Record<FieldSize, string> = { sm: "0.75rem", md: "1rem", lg: "1.375rem" };

const supportsFieldSizing = () => typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content");

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  { size = "md", invalid, mono, align, variant = "field", resize, autosize, maxRows, rows = 3, className, style, value, onInput, ...props },
  ref,
) {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  const pad = variant === "bare" ? "0rem" : PAD[size];

  const fit = () => {
    const el = inner.current;
    if (!autosize || !el || supportsFieldSizing()) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };

  useLayoutEffect(fit, [autosize, value]);
  useEffect(() => {
    const el = inner.current;
    if (!autosize || !el || supportsFieldSizing() || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const seen = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [autosize]);

  const sizing: CSSProperties = autosize
    ? {
        minHeight: `calc(${rows}lh + ${pad})`,
        ...(maxRows ? { maxHeight: `calc(${maxRows}lh + ${pad})` } : null),
      }
    : {};
  const resolvedResize = resize ?? (autosize || variant === "bare" ? "none" : "vertical");

  return (
    <textarea
      ref={mergeRefs(ref, inner)}
      rows={rows}
      value={value}
      aria-invalid={invalid || props["aria-invalid"] || undefined}
      style={{ ...sizing, ...style }}
      onInput={(e) => {
        fit();
        onInput?.(e);
      }}
      className={cn(
        fieldClass({ variant, size, mono, align }),
        variant !== "bare" && !autosize && "os-input--area",
        autosize && "[field-sizing:content]",
        autosize && (maxRows ? "overflow-y-auto" : "overflow-y-hidden"),
        `os-input--resize-${resolvedResize === "vertical" ? "y" : resolvedResize}`,
        className,
      )}
      {...props}
    />
  );
});

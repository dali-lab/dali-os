import { cn } from "~/lib/cn";

export type FieldSize = "sm" | "md" | "lg";
export type FieldVariant = "field" | "bare" | "quiet";
export type FieldTone = "os" | "guest" | "auth";

export function fieldClass({
  variant,
  size,
  mono,
  align,
  tone = "os",
}: {
  variant: FieldVariant;
  tone?: FieldTone;
  size: FieldSize;
  mono?: boolean;
  align?: "left" | "right";
}) {
  return cn(
    "os-input",
    `os-input--${variant}`,
    variant !== "bare" && tone !== "auth" && `os-input--${size}`,
    variant !== "bare" && tone !== "os" && `os-input--${tone}`,
    mono && "os-input--mono",
    align === "right" && "os-input--right",
  );
}

export function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as React.MutableRefObject<T | null>).current = node;
    }
  };
}

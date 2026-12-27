import { cn } from "~/lib/cn";

export type FieldSize = "sm" | "md" | "lg";
export type FieldVariant = "field" | "bare" | "quiet";

export function fieldClass({
  variant,
  size,
  mono,
  align,
}: {
  variant: FieldVariant;
  size: FieldSize;
  mono?: boolean;
  align?: "left" | "right";
}) {
  return cn(
    "os-input",
    `os-input--${variant}`,
    variant !== "bare" && `os-input--${size}`,
    mono && "os-input--mono",
    align === "right" && "os-input--right",
  );
}

/** The box a picker's trigger wears, so it matches a text input beside it. */
export function fieldTriggerClass(size: "sm" | "md" = "md") {
  return cn(fieldClass({ variant: "field", size }), "os-trigger");
}

export function mergeRefs<T>(...refs: Array<React.Ref<T> | undefined>) {
  return (node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as React.MutableRefObject<T | null>).current = node;
    }
  };
}

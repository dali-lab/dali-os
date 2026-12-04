import { cn } from "~/lib/cn";

export type FieldSize = "sm" | "md" | "lg";
export type FieldVariant = "field" | "bare";

const SIZE: Record<FieldSize, string> = {
  sm: "px-2.5 py-1.5 text-[13px]",
  md: "px-3 py-2 text-[13px]",
  lg: "h-11 px-3.5 text-[15px]",
};

export function fieldClass({
  variant,
  size,
  invalid,
  mono,
  align,
}: {
  variant: FieldVariant;
  size: FieldSize;
  invalid?: boolean;
  mono?: boolean;
  align?: "left" | "right";
}) {
  return cn(
    "min-w-0 placeholder:text-os-muted disabled:cursor-not-allowed disabled:opacity-60",
    variant === "bare"
      ? "w-full border-0 bg-transparent p-0 text-inherit outline-none"
      : cn(
          "w-full rounded-lg border bg-os-well text-os-fg outline-none transition-colors focus:border-os-accent read-only:text-os-grey",
          SIZE[size],
          invalid ? "border-destructive" : "border-os-container",
        ),
    mono && "font-mono",
    align === "right" && "text-right tabular-nums",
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

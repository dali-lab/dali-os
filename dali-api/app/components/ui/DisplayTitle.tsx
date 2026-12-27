import type { CSSProperties, ReactNode } from "react";
import { cn } from "~/lib/cn";

const SIZES = {
  page: "os-display os-display--page",
  moment: "os-display os-display--moment",
  card: "os-display os-display--card",
} as const;

/** A name in the display face, for a front page, a color card or a result. Everything else is PageTitle or SectionHeading. */
export function DisplayTitle({
  as: Tag = "h2",
  size,
  children,
  className,
  style,
  id,
}: {
  as?: "h1" | "h2" | "h3" | "p";
  size: keyof typeof SIZES;
  children: ReactNode;
  /** Layout only. The part owns its face, size and weight. */
  className?: string;
  style?: CSSProperties;
  id?: string;
}) {
  return (
    <Tag id={id} style={style} className={cn(SIZES[size], className)}>
      {children}
    </Tag>
  );
}

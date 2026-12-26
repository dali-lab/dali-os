import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { DisplayTitle } from "~/components/ui/DisplayTitle";
import { cn } from "~/lib/cn";

const TONE = { good: "os-moment--good", danger: "os-moment--danger" } as const;

/** The end of something, good or bad: a large mark, a display heading and one line. One on a screen. */
export function ResultMoment({
  icon: Icon,
  photoUrl,
  title,
  children,
  tone = "good",
  as = "h2",
  titleId,
  align = "center",
  fill = false,
  className,
}: {
  icon: LucideIcon;
  /** A face in place of the icon, when the result is about a person. */
  photoUrl?: string | null;
  title: ReactNode;
  children?: ReactNode;
  tone?: keyof typeof TONE;
  as?: "h1" | "h2" | "h3" | "p";
  titleId?: string;
  align?: "center" | "start";
  /** Covers its box in color, for a screen read from across a room. */
  fill?: boolean;
  /** Layout only. */
  className?: string;
}) {
  return (
    <div
      data-moment={tone}
      className={cn(
        "os-moment flex flex-col gap-3",
        TONE[tone],
        align === "center" ? "items-center text-center" : "items-start text-left",
        fill && "os-moment--fill absolute inset-0 justify-center p-6",
        className,
      )}
    >
      {photoUrl ? (
        <img src={photoUrl} alt="" data-slot="photo" className="rounded-full object-cover" />
      ) : (
        <span aria-hidden data-slot="mark" className="grid place-items-center rounded-full">
          <Icon />
        </span>
      )}
      <div className="flex min-w-0 max-w-full flex-col gap-1.5">
        <DisplayTitle as={as} id={titleId} size="moment">
          {title}
        </DisplayTitle>
        {children && <div data-slot="line" className="text-sm">{children}</div>}
      </div>
    </div>
  );
}

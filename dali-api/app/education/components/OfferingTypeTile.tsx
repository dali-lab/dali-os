import { Award, GraduationCap, Presentation } from "lucide-react";
import { OFFERING_TYPE_TINT, type OfferingType } from "~/education/lib/offering-type";
import { cn } from "~/lib/cn";

const TYPE_GLYPH = {
  Miniseries: GraduationCap,
  Fellowship: Award,
  Workshop: Presentation,
} satisfies Record<OfferingType, unknown>;

export function OfferingTypeTile({
  type,
  iconEmoji,
  size = "md",
}: {
  type: OfferingType;
  iconEmoji?: string | null;
  /** `cover` fills the side of a color card, which gives it its ground. */
  size?: "md" | "cover";
}) {
  const Glyph = TYPE_GLYPH[type];
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center leading-none",
        size === "cover" ? "h-full w-full text-3xl" : cn("h-11 w-11 rounded-os-item text-2xl", OFFERING_TYPE_TINT[type]),
      )}
      aria-hidden
    >
      {iconEmoji ? (
        <span>{iconEmoji}</span>
      ) : (
        <Glyph className={size === "cover" ? "size-icon-xl" : "size-icon-lg"} />
      )}
    </div>
  );
}

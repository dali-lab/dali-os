import { useEffect, useRef, useState } from "react";
import { cn } from "~/lib/cn";
import { initialsFromName } from "~/lib/display";
import { Tooltip } from "~/components/ui/floating";
import { useAvatarStatus } from "~/components/presence/PresenceStatusProvider";
import { formatLastActive } from "~/lib/presence";

export type AvatarSize = "xs" | "compact" | "sm" | "md" | "lg";

export interface AvatarProps {
  photoUrl?: string | null;
  name: string;
  size?: AvatarSize;
  className?: string;
  /** When provided and size is sm/md/lg, renders a live presence dot. */
  userId?: string;
}

const SIZES: Record<AvatarSize, string> = {
  xs: "w-5 h-5 text-[9px]",
  compact: "w-6 h-6 text-[10px]",
  sm: "w-8 h-8 text-[11px]",
  md: "w-10 h-10 text-sm",
  lg: "w-12 h-12 text-base",
};

// Dot size scales with avatar size.
const DOT_SIZE: Partial<Record<AvatarSize, string>> = {
  sm: "w-2.5 h-2.5",
  md: "w-3 h-3",
  lg: "w-3.5 h-3.5",
};

/**
 * Tint for an initials placeholder standing in for a missing photo.
 *
 * The os shell deliberately leaves coral unmapped (it's the brand's, and the
 * primary button needs it), but a coral-tinted chip on every photoless person
 * reads as pink chrome the palette doesn't have. These take the same neutral
 * tint the partner org placeholders already use. Exported so the larger
 * profile-page placeholders stay in step with the avatar.
 */
export function useInitialsTint(): string {
  return "bg-os-well text-foreground";
}

export function Avatar({ photoUrl, name, size = "md", className, userId }: AvatarProps) {
  // Only sizes that have visual weight warrant a presence dot; xs contexts
  // (stacked avatar groups, tight lists) are too small and too numerous.
  const showDot = !!userId && size !== "xs" && size !== "compact";
  const tint = useInitialsTint();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    setFailedUrl(null);
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) setFailedUrl(photoUrl ?? null);
  }, [photoUrl]);

  const avatarEl = photoUrl && failedUrl !== photoUrl ? (
    <img
      ref={imgRef}
      src={photoUrl}
      alt={name}
      onError={() => setFailedUrl(photoUrl)}
      className={cn("shrink-0 rounded-full object-cover", tint, SIZES[size], className)}
    />
  ) : (
    <div
      className={cn(
        "shrink-0 overflow-hidden font-medium rounded-full flex items-center justify-center",
        tint,
        SIZES[size],
        className,
      )}
      aria-label={name}
    >
      {initialsFromName(name)}
    </div>
  );

  if (!showDot) return avatarEl;

  return (
    <AvatarWithStatus userId={userId!} size={size} name={name}>
      {avatarEl}
    </AvatarWithStatus>
  );
}

// Separated so the hook only runs when showDot is true (avoids context cost
// for xs/utility avatars that never show a dot).
function AvatarWithStatus({
  userId,
  size,
  name,
  children,
}: {
  userId: string;
  size: AvatarSize;
  name: string;
  children: React.ReactNode;
}) {
  const status = useAvatarStatus(userId);
  const now = new Date();

  const tooltipLabel =
    status?.state === "active"
      ? "Active now"
      : status?.lastActiveAt
        ? formatLastActive(new Date(status.lastActiveAt), now) ?? undefined
        : undefined;

  const dotEl =
    status?.state === "active" ? (
      // Solid green dot for active.
      <span
        aria-hidden
        className={cn(
          "absolute bottom-0 right-0 rounded-full bg-os-green ring-2 ring-background",
          DOT_SIZE[size],
        )}
      />
    ) : status?.state === "recent" ? (
      // Hollow amber ring for recent.
      <span
        aria-hidden
        className={cn(
          "absolute bottom-0 right-0 rounded-full border-2 border-os-amber bg-background ring-2 ring-background",
          DOT_SIZE[size],
        )}
      />
    ) : null;

  if (!dotEl) {
    return <span className="relative inline-flex">{children}</span>;
  }

  const wrapper = (
    <span className="relative inline-flex">
      {children}
      {dotEl}
    </span>
  );

  if (!tooltipLabel) return wrapper;

  return (
    // portal: avatars often sit inside overflow-clipped scroll panes (the
    // directory table, tight lists) — without it the tip is cut off at the edge.
    <Tooltip content={tooltipLabel} placement="top">
      {wrapper}
    </Tooltip>
  );
}

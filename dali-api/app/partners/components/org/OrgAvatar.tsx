import { orgInitials } from "../../lib/partner-directory";

const SIZES = {
  xs: "w-5 h-5 rounded-md text-xs",
  sm: "w-8 h-8 rounded-lg text-xs",
  lg: "w-16 h-16 rounded-os-card text-lg",
} as const;

export function OrgAvatar({
  org,
  size = "sm",
}: {
  org: { name: string; logoDisplayUrl?: string | null; logoUrl?: string | null };
  size?: keyof typeof SIZES;
}) {
  const src = org.logoDisplayUrl ?? org.logoUrl ?? null;
  const dims = SIZES[size];
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className={`${dims} object-contain bg-os-well border border-border flex-shrink-0`}
      />
    );
  }
  return (
    <div
      className={`${dims} bg-os-well text-muted-foreground flex items-center justify-center font-semibold flex-shrink-0`}
    >
      {orgInitials(org.name)}
    </div>
  );
}

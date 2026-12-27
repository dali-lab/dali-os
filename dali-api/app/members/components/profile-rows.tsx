import {
  BookOpen,
  Cake,
  Calendar,
  Clock,
  Fingerprint,
  Github,
  Globe,
  GraduationCap,
  House,
  Linkedin,
  Mail,
  MapPin,
  Phone,
  UtensilsCrossed,
  type LucideIcon,
} from "lucide-react";

/**
 * The profile card's lines, defined once. The read-only card and the inline
 * editor both render from these: same icon, same order, same row geometry, so
 * turning on Edit swaps each line's text for a field without anything else
 * moving.
 */
export const ROW_ICON = {
  majors: GraduationCap,
  minors: BookOpen,
  classYear: Calendar,
  currentLocation: MapPin,
  timeZone: Clock,
  email: Mail,
  netId: Fingerprint,
  hometown: House,
  birthday: Cake,
  dietaryRestrictions: UtensilsCrossed,
  githubUsername: Github,
  linkedinUrl: Linkedin,
  personalSite: Globe,
  phoneNumber: Phone,
} satisfies Record<string, LucideIcon>;

export type RowField = keyof typeof ROW_ICON;

/** Always-visible lines, top to bottom. */
export const MAIN_ROWS = ["majors", "classYear", "currentLocation", "timeZone", "email"] as const satisfies readonly RowField[];
/** Behind "Show more" when reading. */
export const MORE_ROWS = ["minors", "netId", "hometown", "birthday", "dietaryRestrictions"] as const satisfies readonly RowField[];
/** The footer's link buttons when reading; fields at the end of the card when editing. */
export const LINK_ROWS = ["githubUsername", "linkedinUrl", "personalSite", "phoneNumber"] as const satisfies readonly RowField[];

export const ROW_LABEL: Record<RowField, string> = {
  majors: "Majors",
  minors: "Minors",
  classYear: "Class year",
  currentLocation: "Based in",
  timeZone: "Time zone",
  email: "Email",
  netId: "NetID",
  hometown: "Hometown",
  birthday: "Birthday",
  dietaryRestrictions: "Dietary restrictions",
  githubUsername: "GitHub username",
  linkedinUrl: "LinkedIn URL",
  personalSite: "Personal site",
  phoneNumber: "Phone",
};

/** One line: 36px tall, icon column, 12px gap. Reading and editing share it. */
export const ROW = "flex min-h-9 min-w-0 items-center gap-3";
export const ROW_ICON_BOX = "shrink-0 [&>svg]:size-[18px] [&>svg]:stroke-[1.5]";

export function RowIcon({ field }: { field: RowField }) {
  const Icon = ROW_ICON[field];
  return (
    <span aria-hidden className={ROW_ICON_BOX}>
      <Icon />
    </span>
  );
}

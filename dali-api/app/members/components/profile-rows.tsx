import {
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
import { formatBirthday } from "~/lib/birthday";
import type { ProfileMember } from "~/members/lib/profile-page.server";

/** The ID card's lines. Reading and editing both render from these, so turning on Edit moves nothing. */
export const ROW_ICON = {
  majors: GraduationCap,
  minors: GraduationCap,
  classYear: Calendar,
  currentLocation: MapPin,
  timeZone: Clock,
  email: Mail,
  netId: Fingerprint,
  hometown: House,
  birthday: Cake,
  dietaryRestrictions: UtensilsCrossed,
  phoneNumber: Phone,
  githubUsername: Github,
  linkedinUrl: Linkedin,
  personalSite: Globe,
} satisfies Record<string, LucideIcon>;

export type RowField = keyof typeof ROW_ICON;

/** Always shown, top to bottom. */
export const MAIN_ROWS = ["majors", "minors", "classYear", "currentLocation", "timeZone", "email"] as const satisfies readonly RowField[];
/** Behind "Show more" when reading. */
export const MORE_ROWS = ["phoneNumber", "netId", "hometown", "birthday", "dietaryRestrictions"] as const satisfies readonly RowField[];
/** The card's link buttons when reading, and its last fields when editing. */
export const LINK_ROWS = ["githubUsername", "linkedinUrl", "personalSite"] as const satisfies readonly RowField[];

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

export const ROW = "flex min-h-9 min-w-0 items-center gap-3";

export function RowIcon({ field }: { field: RowField }) {
  const Icon = ROW_ICON[field];
  return <Icon className="size-icon-lg shrink-0" aria-hidden />;
}

export type MoreRow = { key: string; field: RowField; text: string };

/** The member's primary address, then the others the viewer may see. */
export function memberEmails(member: ProfileMember): string[] {
  const all = [member.daliEmail, member.dartmouthEmail, member.personalEmail].filter((e): e is string => Boolean(e));
  const preferred = member.preferredEmail?.toLowerCase();
  return [...all].sort((a, b) => Number(b.toLowerCase() === preferred) - Number(a.toLowerCase() === preferred));
}

/** Filled-in details kept behind "Show more"; an empty one is added from Edit. */
export function moreAboutRows(member: ProfileMember): MoreRow[] {
  const values: Array<[RowField, string, string | null | undefined]> = [
    ["phoneNumber", "Phone", member.phoneNumber],
    ["netId", "NetID", member.netId],
    ["hometown", "Hometown", member.hometown],
    ["birthday", "Birthday", formatBirthday(member.birthday)],
    ["dietaryRestrictions", "Dietary", member.dietaryRestrictions],
  ];
  return [
    ...memberEmails(member)
      .slice(1)
      .map((email) => ({ key: email, field: "email" as const, text: `Also: ${email}` })),
    ...values.flatMap(([field, label, value]) => (value ? [{ key: field, field, text: `${label}: ${value}` }] : [])),
  ];
}

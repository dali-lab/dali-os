import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import {
  ArrowRight,
  Calendar,
  Clock,
  Github,
  Globe,
  GraduationCap,
  Linkedin,
  Mail,
  MapPin,
  Pencil,
  Phone,
} from "lucide-react";
import { ProfilePhotoAvatar } from "~/components/ProfilePhotoAvatar";
import { cn } from "~/lib/cn";
import { formatZoneLabel } from "~/lib/timezone";
import type { ProfileMember, ProfilePageData } from "~/members/lib/profile-page.server";
import { NewBadge, BirthdayBadge } from "./WarmthBadges";

const CHIP = "inline-flex items-center rounded-full bg-os-id-chip px-3.5 py-2 text-sm font-bold leading-[18px] text-os-id-chip-ink";
const RING = "flex size-[42px] shrink-0 items-center justify-center rounded-full";

export function idCardChips({
  member,
  groups,
  isStaff,
  isAlumni,
}: {
  member: ProfileMember;
  groups: ProfilePageData["groups"];
  isStaff: boolean;
  isAlumni: boolean;
}): Array<{ key: string; label: string; href?: string }> {
  const chips: Array<{ key: string; label: string; href?: string }> = [
    ...member.domainEligibilities.map((e) => ({
      key: `d-${e.id}`,
      label: `${e.domain.displayName} · ${e.level}`,
    })),
    ...(isStaff ? [{ key: "staff", label: "Staff" }] : []),
    ...(isAlumni ? [{ key: "alumni", label: "Alumni" }] : []),
    ...(member.gradProgram ? [{ key: "grad", label: member.gradProgram }] : []),
    ...groups.map((g) => ({ key: `g-${g.id}`, label: g.name, href: "/members/groups" })),
  ];
  const seen = new Set<string>();
  return chips.filter((c) => {
    const k = c.label.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function idCardLinks(member: ProfileMember) {
  return [
    {
      key: "github",
      label: "GitHub",
      href: member.githubUsername ? `https://github.com/${member.githubUsername}` : null,
      icon: <Github className="size-[18px]" aria-hidden />,
    },
    {
      key: "linkedin",
      label: "LinkedIn",
      href: member.linkedinUrl,
      icon: <Linkedin className="size-[18px]" aria-hidden />,
    },
    {
      key: "site",
      label: "Personal site",
      href: member.personalSite,
      icon: <Globe className="size-[18px]" aria-hidden />,
    },
    {
      key: "phone",
      label: "Phone",
      href: member.phoneNumber ? `tel:${member.phoneNumber}` : null,
      icon: <Phone className="size-[18px]" aria-hidden />,
    },
  ];
}

function useLocalTime(timeZone: string | null): string | null {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (!timeZone) return;
    const fmt = () =>
      new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(new Date());
    setNow(fmt());
    const id = window.setInterval(() => setNow(fmt()), 30_000);
    return () => window.clearInterval(id);
  }, [timeZone]);
  return now;
}

function DetailLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex min-w-0 items-center gap-3 text-base leading-5 text-os-id-ink">
      <span aria-hidden className="shrink-0 [&>svg]:size-5">
        {icon}
      </span>
      <span className="min-w-0 break-all">{children}</span>
    </li>
  );
}

export function ProfileIdCard({
  member,
  photoUrlResolved,
  canEdit,
  isSelf,
  isStaff,
  isAlumni,
  groups,
  showNewBadge,
  showBirthday,
  presenceState,
  presenceLabel,
  onEditProfile,
  cta,
  pass,
}: {
  member: ProfileMember;
  photoUrlResolved: string | null;
  canEdit: boolean;
  isSelf: boolean;
  isStaff: boolean;
  isAlumni: boolean;
  groups: ProfilePageData["groups"];
  showNewBadge: boolean;
  showBirthday: boolean;
  presenceState: string | null;
  presenceLabel: string | null;
  onEditProfile?: () => void;
  cta?: ReactNode;
  /** The check-in pass row, under the details. */
  pass?: ReactNode;
}) {
  const name = `${member.firstName} ${member.lastName}`;
  const chips = idCardChips({ member, groups, isStaff, isAlumni });
  const links = idCardLinks(member);
  const localTime = useLocalTime(member.timeZone);
  const email = member.daliEmail ?? member.dartmouthEmail ?? member.personalEmail;
  const subline = [member.pronouns, member.handle ? `@${member.handle}` : null].filter(Boolean).join(" · ");

  return (
    <aside
      aria-label={`${name}'s profile card`}
      className="relative flex flex-col justify-between gap-8 overflow-hidden rounded-[36px] bg-os-id-card p-7 2xl:p-8 text-os-id-ink lg:sticky lg:top-6 lg:min-h-[max(560px,calc(100dvh-10rem))]"
    >
      <span aria-hidden className="pointer-events-none absolute -right-[70px] -top-[70px] size-[230px] rounded-full bg-os-id-orb" />
      <span aria-hidden className="pointer-events-none absolute -left-[90px] bottom-[60px] size-[260px] rounded-full bg-os-id-orb-2" />

      <div className="relative flex flex-col gap-[22px]">
        <div className="flex min-h-[34px] items-center justify-between gap-2">
          <span className="text-xs font-extrabold uppercase leading-4 tracking-[0.14em]">DALI profile</span>
          <div className="flex items-center gap-2">
            {showNewBadge && <NewBadge />}
            {showBirthday && <BirthdayBadge />}
            {onEditProfile &&
              (isSelf ? (
                <button
                  type="button"
                  onClick={onEditProfile}
                  className="inline-flex items-center gap-1.5 rounded-full bg-os-id-chip px-3 py-1.5 text-[13px] font-bold text-os-id-chip-ink transition-opacity hover:opacity-90"
                >
                  <Pencil className="size-3.5" aria-hidden />
                  Edit
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onEditProfile}
                  aria-label={`Edit ${member.firstName}'s profile`}
                  className="flex size-[34px] items-center justify-center rounded-full bg-os-id-chip text-os-id-chip-ink transition-opacity hover:opacity-90"
                >
                  <Pencil className="size-4" aria-hidden />
                </button>
              ))}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="shrink-0">
            <ProfilePhotoAvatar
              userId={member.id}
              name={name}
              initialPreviewUrl={photoUrlResolved}
              canEdit={canEdit}
              size="card"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h1 className="text-[32px] font-extrabold leading-9 2xl:text-[38px] 2xl:leading-[42px] tracking-[-0.02em]">{name}</h1>
            {subline && <p className="text-[15px] font-semibold leading-5">{subline}</p>}
          </div>
        </div>

        {chips.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Roles and groups">
            {chips.map((c) => (
              <li key={c.key}>
                {c.href ? (
                  <Link to={c.href} className={cn(CHIP, "transition-opacity hover:opacity-90")}>
                    {c.label}
                  </Link>
                ) : (
                  <span className={CHIP}>{c.label}</span>
                )}
              </li>
            ))}
          </ul>
        )}

        <ul className="flex flex-col gap-3.5">
          {member.major && <DetailLine icon={<GraduationCap />}>{member.major}</DetailLine>}
          {member.classYear && <DetailLine icon={<Calendar />}>Class of {member.classYear}</DetailLine>}
          {member.currentLocation ? (
            <DetailLine icon={<MapPin />}>{member.currentLocation}</DetailLine>
          ) : (
            isSelf &&
            onEditProfile && (
              <DetailLine icon={<MapPin />}>
                <button type="button" onClick={onEditProfile} className="underline underline-offset-2">
                  Add city
                </button>
              </DetailLine>
            )
          )}
          {member.timeZone && (
            <DetailLine icon={<Clock />}>
              {localTime ? `${localTime} now · ` : ""}
              {formatZoneLabel(member.timeZone)}
            </DetailLine>
          )}
          {email && <DetailLine icon={<Mail />}>{email}</DetailLine>}
        </ul>
        {pass}
      </div>

      <div className="relative flex flex-col gap-4">
        {(links.length > 0 || presenceLabel) && (
          <div className="flex items-center justify-between gap-3">
            <ul className="flex gap-2.5" aria-label="Links">
              {links.map((l) => (
                <li key={l.key}>
                  {l.href ? (
                    <a
                      href={l.href}
                      target={l.key === "phone" ? undefined : "_blank"}
                      rel="noreferrer"
                      aria-label={l.label}
                      className={cn(RING, "bg-os-id-chip text-os-id-chip-ink transition-opacity hover:opacity-90")}
                    >
                      {l.icon}
                    </a>
                  ) : isSelf && onEditProfile ? (
                    <button
                      type="button"
                      onClick={onEditProfile}
                      aria-label={`Add ${l.label}`}
                      className={cn(RING, "border-2 border-dashed !border-os-id-link text-os-id-link")}
                    >
                      {l.icon}
                    </button>
                  ) : (
                    <span
                      aria-label={`No ${l.label}`}
                      className={cn(RING, "border-2 border-dashed !border-os-id-link text-os-id-link")}
                    >
                      {l.icon}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {presenceLabel && (
              <span className="flex items-center gap-1.5 text-[13px] leading-4 text-os-id-sub">
                {presenceState === "active" && <span aria-hidden className="size-1.5 rounded-full bg-os-green" />}
                {presenceLabel}
              </span>
            )}
          </div>
        )}
        {cta}
      </div>
    </aside>
  );
}

export function IdCardCta({
  icon,
  title,
  subtitle,
  onClick,
  disabled,
}: {
  icon: ReactNode;
  title: string;
  subtitle: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-3.5 rounded-full bg-os-id-cta py-3 pl-3.5 pr-3 text-left transition-opacity hover:opacity-95 disabled:opacity-70"
    >
      <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-os-id-cream text-os-id-chip-ink [&>svg]:size-[22px]">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-lg font-extrabold leading-[22px] text-os-id-chip">{title}</span>
        <span className="text-[13px] leading-4 text-os-id-cta-sub">{subtitle}</span>
      </span>
      <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-full bg-os-id-cream text-os-id-chip-ink">
        <ArrowRight className="size-[18px]" strokeWidth={2.4} />
      </span>
    </button>
  );
}

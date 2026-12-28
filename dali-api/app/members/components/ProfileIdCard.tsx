import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import { ChevronDown, Pencil } from "lucide-react";
import { ProfilePhotoAvatar } from "~/components/ProfilePhotoAvatar";
import { PageTitle } from "~/components/PageTitle";
import { Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { formatTimeOnly } from "~/lib/display";
import { formatZoneShort } from "~/lib/timezone";
import type { ProfileMember, ProfilePageData } from "~/members/lib/profile-page.server";
import { structuredPlace } from "./BasedInField";
import { MAIN_ROWS, ROW, ROW_ICON, ROW_LABEL, RowIcon, type RowField } from "./profile-rows";

export const ID_CARD_PRESSABLE =
  "outline-none transition-[color,opacity,scale,background-color] duration-press ease-os motion-safe:active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-os-id-ink focus-visible:ring-offset-2 focus-visible:ring-offset-os-id-card";

const CHIP = "inline-flex items-center rounded-md bg-os-id-chip/80 px-2.5 py-1 text-sm font-medium leading-4 text-os-id-chip-ink";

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

function siteHost(url: string | null): string | null {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

export function idCardLinks(member: ProfileMember) {
  const links = [
    {
      key: "github",
      label: "GitHub",
      tip: `GitHub: ${member.githubUsername}`,
      href: member.githubUsername ? `https://github.com/${member.githubUsername}` : null,
      icon: <ROW_ICON.githubUsername className="size-icon" aria-hidden />,
    },
    {
      key: "linkedin",
      label: "LinkedIn",
      tip: "LinkedIn",
      href: member.linkedinUrl,
      icon: <ROW_ICON.linkedinUrl className="size-icon" aria-hidden />,
    },
    {
      key: "site",
      label: "Personal site",
      tip: siteHost(member.personalSite) ?? "Personal site",
      href: member.personalSite,
      icon: <ROW_ICON.personalSite className="size-icon" aria-hidden />,
    },
    {
      key: "phone",
      label: "Phone",
      tip: `Call ${member.phoneNumber}`,
      href: member.phoneNumber ? `tel:${member.phoneNumber}` : null,
      icon: <ROW_ICON.phoneNumber className="size-icon" aria-hidden />,
    },
  ];
  return links.filter((l): l is typeof l & { href: string } => Boolean(l.href));
}

function useLocalTime(timeZone: string | null): string | null {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (!timeZone) return;
    const fmt = () =>
      formatTimeOnly(new Date(), timeZone);
    setNow(fmt());
    const id = window.setInterval(() => setNow(fmt()), 30_000);
    return () => window.clearInterval(id);
  }, [timeZone]);
  return now;
}

const VIEW_ROWS: {
  field: RowField;
  label: string;
  node: (m: ProfileMember, localTime: string | null, email: string | null) => ReactNode;
}[] = [
  { field: "majors", label: ROW_LABEL.majors, node: (m) => m.majors.join(", ") },
  { field: "classYear", label: ROW_LABEL.classYear, node: (m) => (m.classYear ? `Class of ${m.classYear}` : null) },
  { field: "currentLocation", label: ROW_LABEL.currentLocation, node: (m) => structuredPlace(m) },
  {
    field: "timeZone",
    label: ROW_LABEL.timeZone,
    node: (m, localTime) =>
      m.timeZone && (
        <>
          {formatZoneShort(m.timeZone)}
          <span className={cn(!localTime && "invisible")}>{"\u00a0·"}</span>{" "}
          <span className={cn("whitespace-nowrap tabular-nums", !localTime && "invisible")}>{localTime ?? "12:00 PM"} now</span>
        </>
      ),
  },
  {
    field: "email",
    label: ROW_LABEL.email,
    node: (_m, _t, email) =>
      email && (
        <a
          href={`mailto:${email}`}
          className="rounded-md underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-os-id-ink"
        >
          {email}
        </a>
      ),
  },
];

/** The same order the editor uses: both walk MAIN_ROWS. */
const MAIN_ROWS_VIEW = MAIN_ROWS.map((f) => VIEW_ROWS.find((r) => r.field === f)!);

function DetailLine({ field, children }: { field: RowField; children: ReactNode }) {
  return (
    <li className={cn(ROW, "text-sm leading-[18px] text-os-id-ink")}>
      <RowIcon field={field} />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </li>
  );
}

/** A line the member hasn't filled in: only people who can edit see it, and it opens the editor. */
function EmptyLine({ field, label, onClick }: { field: RowField; label: string; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(ROW, "-mx-2 w-[calc(100%+1rem)] rounded-os-item px-2 text-left text-sm leading-[18px] text-os-id-sub hover:bg-os-id-ink/10 hover:text-os-id-ink", ID_CARD_PRESSABLE)}
      >
        <RowIcon field={field} />
        <span className="min-w-0">Add {label.toLowerCase()}</span>
      </button>
    </li>
  );
}

/** Whether a capped region's content runs past it, so it can be named and
 *  reached by keyboard only when it actually scrolls. */
function useOverflows(ref: RefObject<HTMLElement | null>) {
  const [overflows, setOverflows] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ref]);
  return overflows;
}

export function ProfileIdCard({
  member,
  photoUrlResolved,
  canEdit,
  isSelf,
  isStaff,
  isAlumni,
  groups,
  presenceState,
  presenceLabel,
  presencePending = false,
  onEditProfile,
  editor,
  sublineEditor,
  editorActions,
  more,
  cta,
  pixelSelf,
}: {
  member: ProfileMember;
  photoUrlResolved: string | null;
  canEdit: boolean;
  isSelf: boolean;
  isStaff: boolean;
  isAlumni: boolean;
  groups: ProfilePageData["groups"];
  presenceState: string | null;
  presenceLabel: string | null;
  /** The presence poll hasn't answered yet: hold the line so the name doesn't jump. */
  presencePending?: boolean;
  onEditProfile?: () => void;
  /** While set, the card's lines turn into this form, in place. */
  editor?: ReactNode;
  /** While editing: pronouns and handle as fields, in the line under the name. */
  sublineEditor?: ReactNode;
  /** Cancel / Save while editing: pinned to the card bottom where Edit normally sits. */
  editorActions?: ReactNode;
  /** Filled-in extras (NetID, hometown, ...) kept behind a Show more toggle. */
  more?: { field: string; label: string; value: string | null | undefined }[];
  cta?: ReactNode;
  /** Their pixel character, and on your own card the way into the lab. */
  pixelSelf?: ReactNode;
}) {
  const name = `${member.firstName} ${member.lastName}`;
  // A word longer than the narrow desktop card's name column would be chopped
  // into four lines beside the avatar; give such a name the card's full width.
  const longName = Math.max(...name.split(/\s+/).map((w) => w.length)) > 12;
  const chips = idCardChips({ member, groups, isStaff, isAlumni });
  const links = idCardLinks(member);
  const localTime = useLocalTime(member.timeZone);
  const email = member.preferredEmail ?? member.daliEmail ?? member.dartmouthEmail ?? member.personalEmail;
  const subline = [member.pronouns, member.handle ? `@${member.handle}` : null].filter(Boolean).join(" · ");
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyOverflows = useOverflows(bodyRef);
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <aside
      aria-label={`${name}'s profile card`}
      className="grid grid-cols-1 gap-5 rounded-os-card bg-os-id-card p-6 text-os-id-ink @xl:max-lg:grid-cols-2 @xl:max-lg:gap-x-8 lg:sticky lg:top-4 lg:flex lg:h-[calc(100dvh-9.5rem)] lg:min-h-[480px] lg:flex-col lg:gap-4"
    >
      <div className="contents lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-4">
      <div className="flex flex-col gap-4 lg:shrink-0">
        <div className={cn("flex items-center gap-3.5", longName && "lg:flex-col lg:items-start")}>
          <div className="shrink-0">
            <ProfilePhotoAvatar
              userId={member.id}
              name={name}
              initialPreviewUrl={photoUrlResolved}
              canEdit={canEdit}
              size="card"
            />
          </div>
          {editor ? (
            // Editing shows only what can change: the photo, pronouns and handle.
            // The name and "Active …" can't be edited here, so they step aside.
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <PageTitle hidden>{name}</PageTitle>
              {sublineEditor}
            </div>
          ) : (
            <div className="flex min-w-0 flex-col gap-0.5">
              <PageTitle className="wrap-anywhere hyphens-auto font-semibold tracking-tight text-os-id-ink 2xl:text-3xl 2xl:leading-[34px]">{name}</PageTitle>
              {subline ? (
                <p className="wrap-anywhere text-sm font-medium leading-[18px]">{subline}</p>
              ) : (
                canEdit &&
                onEditProfile && (
                  <button
                    type="button"
                    onClick={onEditProfile}
                    className={cn("self-start rounded-os-item text-left text-sm font-medium leading-[18px] text-os-id-sub hover:text-os-id-ink", ID_CARD_PRESSABLE)}
                  >
                    Add pronouns and handle
                  </button>
                )
              )}
              {presenceLabel ? (
                <p className="flex items-center gap-1.5 text-xs leading-4 text-os-id-sub">
                  {presenceState === "active" && <span aria-hidden className="size-1.5 rounded-full bg-os-green" />}
                  {presenceLabel}
                </p>
              ) : (
                presencePending && (
                  <p aria-hidden className="invisible text-xs leading-4">
                    Active now
                  </p>
                )
              )}
            </div>
          )}
        </div>

      </div>

      <div
        ref={bodyRef}
        data-testid="id-card-body"
        tabIndex={bodyOverflows ? 0 : undefined}
        role={bodyOverflows ? "region" : undefined}
        aria-label={bodyOverflows ? "Profile details" : undefined}
        className="flex flex-col gap-4 rounded-os-item outline-none focus-visible:ring-2 focus-visible:ring-ring lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2 lg:os-scroll-fade no-scrollbar overscroll-contain"
      >
        {editor ? (
          editor
        ) : (
        <ul className="flex flex-col gap-3">
          {MAIN_ROWS_VIEW.map(({ field, label, node }) => {
            const value = node(member, localTime, email);
            if (value) return <DetailLine key={field} field={field}>{value}</DetailLine>;
            if (canEdit && onEditProfile && field !== "email")
              return <EmptyLine key={field} field={field} label={label} onClick={onEditProfile} />;
            return null;
          })}
        </ul>
        )}

        {!editor && more && more.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((o) => !o)}
              className={cn("flex items-center gap-1 self-start rounded-os-item text-sm font-medium text-os-id-ink hover:opacity-80", ID_CARD_PRESSABLE)}
            >
              {moreOpen ? "Show less" : "Show more"}
              <ChevronDown aria-hidden className={cn("size-icon transition-transform", moreOpen && "rotate-180")} />
            </button>
            {moreOpen && (
              <ul className="flex flex-col gap-3">
                {more.map((r) => (
                  <DetailLine key={r.field} field={r.field as RowField}>
                    {r.label}: {r.value}
                  </DetailLine>
                ))}
              </ul>
            )}
          </div>
        )}

      <div className="flex flex-col gap-4 empty:hidden">
        {chips.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Roles and groups">
            {chips.map((c) => (
              <li key={c.key}>
                {c.href ? (
                  <Tooltip content="See groups">
                    <Link to={c.href} className={cn(CHIP, ID_CARD_PRESSABLE, "hover:bg-os-id-chip-hover")}>
                      {c.label}
                    </Link>
                  </Tooltip>
                ) : (
                  <span className={CHIP}>{c.label}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {pixelSelf}
      </div>
      </div>
      </div>

      <div className={cn("flex flex-col gap-5 @xl:max-lg:col-span-2 @xl:max-lg:flex-row @xl:max-lg:items-center @xl:max-lg:justify-between @xl:max-lg:gap-6 lg:shrink-0", editor ? "hidden" : undefined)}>
        {links.length > 0 && (
          <div className="flex min-h-9 items-center justify-between gap-3 @xl:max-lg:justify-start">
            <ul className="flex gap-2" aria-label="Links">
              {links.map((l) => (
                <li key={l.key}>
                  <Tooltip content={l.tip}>
                    <a
                      href={l.href}
                      target={l.key === "phone" ? undefined : "_blank"}
                      rel="noreferrer"
                      aria-label={l.label}
                      className={cn("flex size-9 shrink-0 items-center justify-center rounded-os-item bg-os-id-chip/80 text-os-id-chip-ink hover:bg-os-id-chip-hover", ID_CARD_PRESSABLE)}
                    >
                      {l.icon}
                    </a>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>
        )}
        {(onEditProfile || cta) && (
          <div className="flex flex-col gap-2 @xl:max-lg:min-w-0 @xl:max-lg:max-w-md @xl:max-lg:flex-1 @xl:max-lg:flex-row">
            {onEditProfile && (
              <button
                type="button"
                onClick={onEditProfile}
                aria-label={isSelf ? "Edit your profile" : `Edit ${member.firstName}'s profile`}
                className={cn("flex w-full items-center justify-center gap-2 @xl:max-lg:flex-1 rounded-os-item bg-os-id-chip/80 px-4 py-2.5 text-sm font-semibold text-os-id-chip-ink hover:bg-os-id-chip-hover", ID_CARD_PRESSABLE)}
              >
                <Pencil className="size-icon" aria-hidden />
                Edit
              </button>
            )}
            {cta && <div className="@xl:max-lg:min-w-0 @xl:max-lg:flex-1">{cta}</div>}
          </div>
        )}
      </div>
      {editor && editorActions && <div className="flex justify-end gap-2 lg:shrink-0">{editorActions}</div>}
    </aside>
  );
}

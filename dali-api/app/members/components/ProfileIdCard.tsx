import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import { ChevronDown, Pencil } from "lucide-react";
import { PageTitle } from "~/components/PageTitle";
import { ProfilePhotoAvatar } from "~/components/ProfilePhotoAvatar";
import { Button } from "~/components/ui/Button";
import { Tooltip } from "~/components/ui/floating";
import { IconLink } from "~/components/ui/IconButton";
import { cn } from "~/lib/cn";
import { formatTimeOnly } from "~/lib/display";
import { formatZoneLabel, formatZoneShort } from "~/lib/timezone";
import type { ProfileMember, ProfilePageData } from "~/members/lib/profile-page.server";
import { structuredPlace } from "./BasedInField";
import { LINK_ROWS, MAIN_ROWS, ROW, ROW_ICON, ROW_LABEL, RowIcon, memberEmails, moreAboutRows, type RowField } from "./profile-rows";

export const ID_CARD_PRESSABLE =
  "outline-none transition motion-safe:active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-os-id-ink focus-visible:ring-offset-2 focus-visible:ring-offset-os-id-card";

const CHIP = "inline-flex items-center rounded-md bg-os-id-chip/80 px-2.5 py-1 text-sm font-medium leading-4 text-os-id-chip-ink";

export function idCardChips({
  member,
  groups,
  isStaff,
  hasAlumniView,
}: {
  member: ProfileMember;
  groups: ProfilePageData["groups"];
  isStaff: boolean;
  hasAlumniView: boolean;
}): Array<{ key: string; label: string; href?: string }> {
  const chips: Array<{ key: string; label: string; href?: string }> = [
    ...member.domainEligibilities.map((e) => ({ key: `d-${e.id}`, label: `${e.domain.displayName} · ${e.level}` })),
    ...(isStaff ? [{ key: "staff", label: "Staff" }] : []),
    ...(hasAlumniView ? [{ key: "alumni", label: "Alumni" }] : []),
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

export function idCardLinks(member: ProfileMember): Array<{ field: RowField; label: string; href: string }> {
  const hrefs: Record<(typeof LINK_ROWS)[number], { label: string; href: string | null }> = {
    githubUsername: { label: "GitHub", href: member.githubUsername ? `https://github.com/${member.githubUsername}` : null },
    linkedinUrl: { label: "LinkedIn", href: member.linkedinUrl },
    personalSite: { label: "Personal site", href: member.personalSite },
  };
  return LINK_ROWS.flatMap((field) => {
    const { label, href } = hrefs[field];
    return href ? [{ field, label, href }] : [];
  });
}

function useLocalTime(timeZone: string | null): string | null {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (!timeZone) return;
    const tick = () => setNow(formatTimeOnly(new Date(), timeZone));
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [timeZone]);
  return now;
}

function LocalTime({ timeZone }: { timeZone: string }) {
  const now = useLocalTime(timeZone);
  return (
    <Tooltip content={formatZoneLabel(timeZone)} variant="rich" openOnTap>
      <span tabIndex={0} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-os-id-ink">
        {formatZoneShort(timeZone)}
        {now && (
          <>
            {"\u00a0· "}
            <span className="whitespace-nowrap tabular-nums">{`${now} now`}</span>
          </>
        )}
      </span>
    </Tooltip>
  );
}

function mainValue(field: (typeof MAIN_ROWS)[number], member: ProfileMember): ReactNode {
  switch (field) {
    case "majors":
      return member.majors.join(", ");
    case "minors":
      return member.minors.length > 0 && `Minor in ${member.minors.join(", ")}`;
    case "classYear":
      return member.classYear && `Class of ${member.classYear}`;
    case "currentLocation":
      return structuredPlace(member);
    case "timeZone":
      return member.timeZone && <LocalTime timeZone={member.timeZone} />;
    case "email": {
      const email = memberEmails(member)[0];
      return (
        email && (
          <a href={`mailto:${email}`} className={cn("rounded-md underline-offset-2 hover:underline", ID_CARD_PRESSABLE)}>
            {email}
          </a>
        )
      );
    }
  }
}

function DetailLine({ field, children }: { field: RowField; children: ReactNode }) {
  return (
    <li className={cn(ROW, "text-sm text-os-id-ink")}>
      <RowIcon field={field} />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </li>
  );
}

function EmptyLine({ field, onClick }: { field: RowField; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className={cn(ROW, "w-full rounded-os-item text-left text-sm text-os-id-sub hover:text-os-id-ink", ID_CARD_PRESSABLE)}
      >
        <RowIcon field={field} />
        <span className="min-w-0">Add {ROW_LABEL[field].toLowerCase()}</span>
      </button>
    </li>
  );
}

/** Whether a region's content runs past it, so it is named and reached by keyboard only when it scrolls. */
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
  hasAlumniView,
  groups,
  badges,
  presenceState = null,
  presenceLabel,
  presencePending = false,
  onEditProfile,
  editor,
  sublineEditor,
  editorActions,
  character,
  actions,
  requests,
  pass,
}: {
  member: ProfileMember;
  photoUrlResolved: string | null;
  canEdit: boolean;
  isSelf: boolean;
  isStaff: boolean;
  hasAlumniView: boolean;
  groups: ProfilePageData["groups"];
  /** New and birthday marks, beside the last-active line. */
  badges?: ReactNode;
  presenceState?: string | null;
  presenceLabel: string | null;
  /** The presence poll hasn't answered yet: hold the line so the name doesn't jump. */
  presencePending?: boolean;
  onEditProfile?: () => void;
  /** While set, the card's lines turn into this form, in place. */
  editor?: ReactNode;
  /** Pronouns and handle as fields, in the line under the name. */
  sublineEditor?: ReactNode;
  editorActions?: ReactNode;
  character?: ReactNode;
  /** What a visitor can do: ask for a coffee chat, leave a note. */
  actions?: ReactNode;
  /** Requests between the viewer and this member. */
  requests?: ReactNode;
  pass?: ReactNode;
}) {
  const name = `${member.firstName} ${member.lastName}`;
  // A word longer than the narrow name column would break into several lines beside the photo.
  const longName = Math.max(...name.split(/\s+/).map((w) => w.length)) > 12;
  const chips = idCardChips({ member, groups, isStaff, hasAlumniView });
  const links = idCardLinks(member);
  const more = moreAboutRows(member);
  const subline = [member.pronouns, member.handle ? `@${member.handle}` : null].filter(Boolean).join(" · ");
  const bodyRef = useRef<HTMLDivElement>(null);
  const bodyOverflows = useOverflows(bodyRef);
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <aside
      aria-label={`${name}'s profile card`}
      className="flex flex-col gap-5 rounded-os-card bg-os-id-card p-6 text-os-id-ink lg:sticky lg:top-4 lg:h-[calc(100dvh-9.5rem)] lg:min-h-[480px]"
    >
      <div className={cn("flex shrink-0 items-center gap-3.5", longName && "lg:flex-col lg:items-start")}>
        <ProfilePhotoAvatar
          userId={member.id}
          name={name}
          initialPreviewUrl={photoUrlResolved}
          canEdit={canEdit}
          size="card"
        />
        {editor ? (
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 lg:w-full">
            <PageTitle hidden>{name}</PageTitle>
            {sublineEditor}
          </div>
        ) : (
          <div className="flex min-w-0 flex-col gap-0.5">
            <PageTitle className="wrap-anywhere hyphens-auto">{name}</PageTitle>
            {subline ? (
              <p className="wrap-anywhere text-sm font-medium">{subline}</p>
            ) : (
              onEditProfile && (
                <button
                  type="button"
                  onClick={onEditProfile}
                  className={cn("self-start rounded-md text-left text-sm font-medium text-os-id-sub hover:text-os-id-ink", ID_CARD_PRESSABLE)}
                >
                  Add pronouns and handle
                </button>
              )
            )}
            <div className="flex flex-wrap items-center gap-2 empty:hidden">
              {presenceLabel ? (
                <p className="flex items-center gap-1.5 text-xs text-os-id-sub">
                  <span
                    aria-hidden
                    className={cn("size-1.5 rounded-full", presenceState === "active" ? "bg-os-green" : "border border-os-id-sub")}
                  />
                  {presenceLabel}
                </p>
              ) : (
                presencePending && (
                  <p aria-hidden className="invisible text-xs">
                    Active now
                  </p>
                )
              )}
              {badges}
            </div>
          </div>
        )}
      </div>

      <div
        ref={bodyRef}
        data-testid="id-card-body"
        tabIndex={bodyOverflows ? 0 : undefined}
        role={bodyOverflows ? "region" : undefined}
        aria-label={bodyOverflows ? "Profile details" : undefined}
        className="flex flex-col gap-4 rounded-os-item no-scrollbar overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-os-id-ink lg:-mx-2 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-2"
      >
        {editor ?? (
          <>
            <ul className="flex flex-col gap-1">
              {MAIN_ROWS.map((field) => {
                const value = mainValue(field, member);
                if (value) {
                  return (
                    <DetailLine key={field} field={field}>
                      {value}
                    </DetailLine>
                  );
                }
                return onEditProfile && field !== "email" ? <EmptyLine key={field} field={field} onClick={onEditProfile} /> : null;
              })}
            </ul>

            {more.length > 0 && (
              <div className="flex flex-col gap-1">
                <button
                  type="button"
                  aria-expanded={moreOpen}
                  onClick={() => setMoreOpen((o) => !o)}
                  className={cn("flex items-center gap-1 self-start rounded-md text-sm font-medium text-os-id-ink hover:opacity-80", ID_CARD_PRESSABLE)}
                >
                  {moreOpen ? "Show less" : "Show more"}
                  <ChevronDown aria-hidden className={cn("size-icon transition-transform", moreOpen && "rotate-180")} />
                </button>
                {moreOpen && (
                  <ul className="flex flex-col gap-1">
                    {more.map((r) => (
                      <DetailLine key={r.key} field={r.field}>
                        {r.text}
                      </DetailLine>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {chips.length > 0 && (
              <ul className="flex flex-wrap gap-1.5" aria-label="Roles and groups">
                {chips.map((c) => (
                  <li key={c.key}>
                    {c.href ? (
                      <Link to={c.href} className={cn(CHIP, ID_CARD_PRESSABLE, "hover:bg-os-id-chip")}>
                        {c.label}
                      </Link>
                    ) : (
                      <span className={CHIP}>{c.label}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {character}
            {requests}
            {pass}
          </>
        )}
      </div>

      {editor ? (
        <div className="flex shrink-0 justify-end gap-2">{editorActions}</div>
      ) : (
        <div className="flex shrink-0 flex-col gap-3 empty:hidden">
          {links.length > 0 && (
            <ul className="flex gap-2" aria-label="Links">
              {links.map((l) => {
                return (
                  <li key={l.field}>
                    <IconLink
                      label={l.label}
                      icon={ROW_ICON[l.field]}
                      size="md"
                      href={l.href}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-os-id-chip/80 text-os-id-chip-ink hover:bg-os-id-chip hover:text-os-id-chip-ink"
                    />
                  </li>
                );
              })}
            </ul>
          )}
          {onEditProfile && (
            <Button
              variant="secondary"
              onClick={onEditProfile}
              aria-label={isSelf ? "Edit your profile" : `Edit ${member.firstName}'s profile`}
              className="w-full"
            >
              <Pencil className="size-icon" aria-hidden />
              Edit
            </Button>
          )}
          {actions}
        </div>
      )}
    </aside>
  );
}

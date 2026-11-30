import { useEffect, useRef, useState, type ReactNode } from "react";
import { useOpenBeside } from "~/components/side-panel/use-side-panel";
import {
  Form,
  Link,
  useFetcher,
  useLocation,
  useRevalidator,
  useSearchParams,
  useSubmit,
} from "react-router";
import { Select, Tooltip, InfoTip } from "~/components/ui/floating";
import {
  ArrowRight,
  AtSign,
  Briefcase,
  Cake,
  Clock,
  FileText,
  Fingerprint,
  Github,
  Globe,
  GraduationCap,
  Layers,
  Linkedin,
  Lock,
  Mail,
  MapPin,
  MapPinned,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Shield,
  Trash2,
  Upload,
  User as UserIcon,
  UsersRound,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import { ProjectIcon } from "~/components/ProjectIcon";
import { ProfilePhotoAvatar } from "~/components/ProfilePhotoAvatar";
import { Avatar } from "~/components/ui/Avatar";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PresenceBar } from "~/components/collab/PresenceBar";
import {
  DetailEditRow,
  DetailRow,
  OS_DETAIL_ICON,
  PageTabRow,
} from "~/components/os-page";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { PersonalNotesRail } from "./PersonalNotesRail";
import { BasedInField, structuredPlace } from "./BasedInField";
import { ProfileRequestCta } from "./ProfileRequestButtons";
import type { LevelUpRequest } from "~/members/lib/level-up-request.server";
import { ProfileIdCard } from "./ProfileIdCard";
import { ProfileMentorshipTab } from "./ProfileMentorship";
import { AchievementsBlock } from "./AchievementsBlock";
import { HistoryTimeline, StandingCard } from "./ProfileActivity";
import { buttonClasses } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { useConfirmSubmit, useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { Button } from "~/components/ui/Button";
import { IconButton } from "~/components/ui/IconButton";
import { Modal, ModalHeader } from "~/components/Modal";
import { ImportWorkHistoryModal } from "./ImportWorkHistoryModal";
import { WorkExperienceFields, type WorkExperienceFieldValues } from "./WorkExperienceFields";
import { modalCardClass } from "~/components/os-chrome";
import {
  formatMonthRange,
  workModeLabel,
  type WorkExperienceItem,
} from "~/members/lib/work-experience";
import type { Level } from "~/admin/lib/eligibility";
import { APPLICATION_TZ, formatZoneLabel } from "~/lib/timezone";
import type {
  ProfileMember,
  ProfilePageData,
  ProfileProjectAssignment,
} from "~/members/lib/profile-page.server";
import { useAvatarStatus } from "~/components/presence/PresenceStatusProvider";
import { formatLastActive } from "~/lib/presence";
import { isNewMember, isBirthdayToday } from "~/members/lib/warmth";
import { NewBadge, BirthdayBadge } from "~/members/components/WarmthBadges";
import { attendanceCopy } from "~/education/lib/session-time";
import { WarningCaseSection } from "~/mentorship/components/WarningCaseSection";

// A member reads as a project does: the same hero (the photo as this page's
// icon, the name at 32px, its labelled clusters to the right), the same tab
// strip, and the same sections — a title on the page ground with its content on
// one card under it. See app/components/os-page.tsx for the shared parts.

const TABS = ["profile", "activity", "mentorship"] as const;
type Tab = (typeof TABS)[number];

const TAB_LABELS: Record<Tab, string> = {
  profile: "Profile",
  activity: "Activity",
  mentorship: "Mentorship",
};

function isTab(x: string | null): x is Tab {
  return (TABS as readonly string[]).includes(x ?? "");
}

export function MemberProfileView({
  data,
  actionError,
}: {
  data: ProfilePageData;
  actionError?: string | null;
}) {
  const {
    member,
    roleLabels,
    isStaff,
    isAlumni,
    projectHistory,
    pendingReviews,
    showReviewsRow,
    isSelf,
    resume,
    coffeeChatSent,
    resumeReviewSent,
    openTo,
    canEdit,
    canManageEligibility,
    allDomains,
    photoUrlResolved,
    collabToken,
    currentUserId,
    presenceUserName,
    presencePhotoUrl,
    presenceSubtitle,
    allowedLevels,
    mentorship,
    notes,
    sharedWithMe,
    favoriteIds,
    achievements,
    compliance,
    wallet,
    canRevokeWalletPass,
    groups,
    canSeeGroups,
  } = data;

  // Tabs live in the URL (?tab=) like the project page's, so a tab is a link
  // worth sending and switching one keeps your place on the page.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const wantTab = isTab(tabParam) ? tabParam : "profile";
  const tab: Tab =
    wantTab === "mentorship" && !mentorship ? "profile" : wantTab;
  const setTab = (next: Tab) => {
    if (next === tab) return;
    setSearchParams(
      (prev) => {
        prev.set("tab", next);
        return prev;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  // The project hub deep-links to a member's assignments (#project-assignments)
  // to change a level, and those now live under Activity. Done in an effect
  // rather than in the tab resolution above because the server never sees a
  // hash — reading it during render would mismatch on hydration.
  const location = useLocation();
  useEffect(() => {
    if (location.hash === "#project-assignments") setTab("activity");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.hash]);

  const openBeside = useOpenBeside();
  function openNote(note: { id: string; title: string }) {
    openBeside({ href: `/documents/${note.id}` });
  }

  // Live "last active" for this member's header (respects their hide-activity
  // setting server-side). A snapshot of `now` per render is fine — the poll
  // refreshes the status, not the clock.
  const presence = useAvatarStatus(member.id);
  const presenceLabel =
    presence?.state === "active"
      ? "Active now"
      : presence?.lastActiveAt
        ? formatLastActive(new Date(presence.lastActiveAt), new Date())
        : null;
  const showNewBadge =
    !isAlumni &&
    isNewMember(
      {
        onboardedAt: member.onboardedAt ? new Date(member.onboardedAt) : null,
        createdAt: new Date(member.createdAt),
      },
      new Date(),
    );
  const [editingAbout, setEditingAbout] = useState(false);
  const editableAssignments = new Map(
    projectHistory.filter((g) => g.isCurrent).flatMap((g) => g.assignments.map((a) => [a.id, a] as const)),
  );
  const openWarnings = data.warningCase?.warnings.filter((w) => w.status === "open").length ?? 0;
  const showBirthday =
    !!member.birthday && isBirthdayToday(new Date(member.birthday), new Date());

  const page = (
    <div className="flex flex-col gap-3">
      <PresenceBar className="self-end" />

      <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] 2xl:grid-cols-[320px_minmax(0,1fr)] 2xl:gap-8">
      <ProfileIdCard
        member={member}
        photoUrlResolved={photoUrlResolved}
        canEdit={canEdit}
        isSelf={isSelf}
        isStaff={isStaff}
        isAlumni={isAlumni}
        groups={canSeeGroups ? groups : []}
        showNewBadge={showNewBadge}
        showBirthday={showBirthday}
        presenceState={presence?.state ?? null}
        presenceLabel={presenceLabel}
        pass={
          (isSelf && wallet) || canRevokeWalletPass ? (
            <WalletPassRow wallet={wallet} isSelf={isSelf} canRevoke={canRevokeWalletPass} />
          ) : undefined
        }
        onEditProfile={canEdit ? () => setEditingAbout(true) : undefined}
        cta={
          isSelf ? undefined : (
            <ProfileRequestCta
              openTo={openTo}
              firstName={member.firstName}
              coffeeChatSent={coffeeChatSent}
              resumeReviewSent={resumeReviewSent}
            />
          )
        }
      />

      <Modal open={editingAbout && canEdit} onClose={() => setEditingAbout(false)} labelledBy="edit-profile-title" containerClassName={modalCardClass("max-w-xl")}>
        <ModalHeader titleId="edit-profile-title" title="Edit profile" onClose={() => setEditingAbout(false)} />
        <AboutEditor member={member} onClose={() => setEditingAbout(false)} />
      </Modal>

      <div className="flex min-w-0 flex-col overflow-hidden rounded-[28px] bg-os-card lg:h-[calc(100dvh-9.5rem)] lg:min-h-[480px]">
      <div className="shrink-0 px-4 pt-4 sm:px-5 sm:pt-5">
      <PageTabRow
        label="Profile sections"
        variant="pill"
        tabs={TABS.filter((t) => t !== "mentorship" || mentorship).map((t) => ({
          label: TAB_LABELS[t],
          badge:
            t === "activity" && openWarnings > 0 ? (
              <TabCount count={openWarnings} label="open warnings" />
            ) : undefined,
          active: tab === t,
          onClick: () => setTab(t),
        }))}
      />
      </div>

      {actionError && (
        <div className="mx-4 mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:mx-5">
          {actionError}
        </div>
      )}

      {/* One well for every tab, with a floor under it so a short tab doesn't
          collapse the page under your scroll offset — same as the project
          page's tab body. */}
      <div className="flex min-h-[25vh] flex-col gap-4 p-4 no-scrollbar overscroll-none sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
        {tab === "profile" && (
          <div className="grid grid-cols-1 gap-4 xl:flex-1 xl:grid-cols-2 xl:grid-rows-[minmax(0,1fr)_auto]">
            <div className="flex flex-col gap-4">
              <MoreAboutCard member={member} canEdit={canEdit} />
              <WorkExperienceCard
                memberId={member.id}
                experiences={member.workExperiences}
                canEdit={canEdit}
                isSelf={isSelf}
                resume={resume}
              />
            </div>
            <DomainsCard
              memberName={`${member.firstName} ${member.lastName}`}
              levelUpRequest={data.levelUpRequest}
              roleLabels={roleLabels}
              eligibilities={member.domainEligibilities}
              allDomains={allDomains}
              canManage={canManageEligibility}
              isSelf={isSelf}
              allowedLevels={allowedLevels}
            />
            <div className="xl:col-span-2">
              <AchievementsBlock achievements={achievements} showLocked={isSelf || canManageEligibility} />
            </div>
          </div>
        )}

        {tab === "activity" && (
          <>
            {data.warningCase && (
              <WarningCaseSection warnings={data.warningCase.warnings} people={data.warningCase.people} />
            )}

            {isSelf && showReviewsRow && (
              <Link
                to="/hiring?view=reviews"
                className="flex items-center gap-2 rounded-[14px] bg-os-bg px-5 py-3 text-sm text-foreground hover:bg-os-card-hover"
              >
                <MessageSquare className="size-4 text-os-grey" aria-hidden />
                {`${pendingReviews} review${pendingReviews === 1 ? "" : "s"} in progress`}
                <span className="ml-auto text-xs font-medium text-os-accent">Go to reviews →</span>
              </Link>
            )}

            {compliance ? (
              <div className="flex flex-col gap-4 xl:min-h-[220px] xl:flex-1 xl:flex-row xl:items-stretch">
                <StandingCard compliance={compliance} isSelf={isSelf} termCode={data.termCode} />
                <HistoryTimeline
                  groups={data.history}
                  renderTrailing={
                    canManageEligibility
                      ? (e) => {
                          const a = e.assignmentId ? editableAssignments.get(e.assignmentId) : undefined;
                          return a ? <ProfileLevelEditor assignment={a} /> : null;
                        }
                      : undefined
                  }
                />
              </div>
            ) : (
              <HistoryTimeline groups={data.history} plain />
            )}
          </>
        )}

        {tab === "mentorship" && mentorship && (
          <ProfileMentorshipTab
            data={mentorship}
            memberFirstName={member.firstName}
            collabToken={collabToken}
            userName={presenceUserName}
          />
        )}
      </div>
      </div>
      </div>
    </div>
  );

  return collabToken ? (
    <PresenceProvider
      pageId={`member:${member.id}`}
      token={collabToken}
      userName={presenceUserName}
      userId={currentUserId}
      photoUrl={presencePhotoUrl}
      subtitle={presenceSubtitle}
    >
      {page}
    </PresenceProvider>
  ) : (
    page
  );
}

// ─── Hero ───────────────────────────────────────────────────────────────────

function TabCount({ count, label }: { count: number; label: string }) {
  return (
    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-os-red px-1.5 text-[11px] font-extrabold leading-none text-os-bg">
      {count}
      <span className="sr-only"> {label}</span>
    </span>
  );
}

// ─── Profile card helpers ────────────────────────────────────────────────────

/** Title row for each white card on the profile sheet. */
function CardHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-6 pt-5 pb-2">
      <h3 className="flex-1 text-lg font-extrabold leading-6 text-foreground">{title}</h3>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}

/** Inline edit / cancel+save controls for a profile card header. */
function CardEditControls({
  editing,
  onEdit,
  onCancel,
  onSave,
  busy,
}: {
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  busy?: boolean;
}) {
  if (editing) {
    return (
      <div className="flex items-center justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={onSave} disabled={busy} className="!bg-foreground !text-os-bg hover:!opacity-90">
          Save
        </Button>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onEdit}
      className="inline-flex items-center gap-1 text-[12px] font-semibold text-os-grey hover:text-foreground border border-os-container hover:border-os-container-hi px-2.5 py-1 rounded-full transition-colors"
    >
      <Pencil className="w-3 h-3" />
      Edit
    </button>
  );
}

// Hidden inputs for all personal text fields NOT owned by the current card.
// Required so the `profile` action doesn't clear fields it doesn't receive.
function PersonalHiddenFields({
  member,
  exclude,
}: {
  member: ProfileMember;
  exclude: ReadonlySet<string>;
}) {
  const fields: Array<[string, string]> = [
    ["firstName", member.firstName],
    ["lastName", member.lastName],
    ["pronouns", member.pronouns ?? ""],
    ["major", member.major ?? ""],
    ["classYear", member.classYear?.toString() ?? ""],
    ["hometown", member.hometown ?? ""],
    ["currentLocation", member.currentLocation ?? ""],
    ["birthday", birthdayInputValue(member.birthday)],
    ["dietaryRestrictions", member.dietaryRestrictions ?? ""],
    ["phoneNumber", member.phoneNumber ?? ""],
    ["personalEmail", member.personalEmail ?? ""],
    ["githubUsername", member.githubUsername ?? ""],
    ["linkedinUrl", member.linkedinUrl ?? ""],
    ["personalSite", member.personalSite ?? ""],
    ["timeZone", member.timeZone ?? ""],
    ["netId", member.netId ?? ""],
    ["handle", member.handle ?? ""],
  ];
  return (
    <>
      {fields
        .filter(([name]) => !exclude.has(name))
        .map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
    </>
  );
}

// ─── About card ─────────────────────────────────────────────────────────────

const ABOUT_FIELDS = new Set([
  "pronouns",
  "handle",
  "netId",
  "major",
  "classYear",
  "hometown",
  "currentLocation",
  "birthday",
  "dietaryRestrictions",
]);

function aboutDetails(member: ProfileMember) {
  const ic = "h-3.5 w-3.5";
  return [
    { label: "Handle", icon: null, value: member.handle ? `@${member.handle}` : null },
    { label: "Pronouns", icon: <UserIcon className={ic} />, value: member.pronouns },
    { label: "NetID", icon: <Fingerprint className={ic} />, value: member.netId },
    { label: "Major", icon: <GraduationCap className={ic} />, value: member.major },
    { label: "Class year", icon: <GraduationCap className={ic} />, value: member.classYear ? `Class of ${member.classYear}` : null },
    { label: "Hometown", icon: <MapPin className={ic} />, value: member.hometown },
    { label: "Based in", icon: <MapPinned className={ic} />, value: member.currentLocation },
    { label: "Birthday", icon: <Cake className={ic} />, value: formatBirthday(member.birthday) },
    { label: "Dietary", icon: <Utensils className={ic} />, value: member.dietaryRestrictions },
    ...memberEmails(member).map((e) => ({ label: "Email", icon: <Mail className={ic} />, value: e })),
    { label: "Phone", icon: <Phone className={ic} />, value: member.phoneNumber },
    { label: "Personal site", icon: <Globe className={ic} />, value: member.personalSite ? member.personalSite.replace(/^https?:\/\//, "").replace(/\/$/, "") : null, href: member.personalSite },
    { label: "GitHub", icon: <Github className={ic} />, value: member.githubUsername, href: member.githubUsername ? `https://github.com/${member.githubUsername}` : null },
    { label: "LinkedIn", icon: <Linkedin className={ic} />, value: member.linkedinUrl ? member.linkedinUrl.replace(/^https?:\/\//, "").replace(/\/$/, "") : null, href: member.linkedinUrl },
    { label: "Time zone", icon: <Clock className={ic} />, value: member.timeZone ? formatZoneLabel(member.timeZone) : null },
  ].filter((r): r is typeof r & { value: string; href?: string | null } => Boolean(r.value));
}

function AboutEditor({ member, onClose }: { member: ProfileMember; onClose: () => void }) {
  const submit = useSubmit();
  const formRef = useRef<HTMLFormElement | null>(null);
  const { formClass } = useOsChrome();
  const ic = OS_DETAIL_ICON;

  function save() {
    if (formRef.current) submit(formRef.current);
    onClose();
  }

  return (
    <Form method="post" ref={formRef}>
      <input type="hidden" name="intent" value="profile" />
      <PersonalHiddenFields member={member} exclude={EDITOR_FIELDS} />
      <div className="flex flex-col gap-3">
        <div className={cn(formClass, "grid grid-cols-[max-content_1fr]")}>
              <DetailEditRow icon={<UserIcon className={ic} />} label="Pronouns">
                <input
                  name="pronouns"
                  type="text"
                  defaultValue={member.pronouns ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<AtSign className={ic} />}
                label="Handle"
                infoTip={<InfoTip content="How people @mention you" />}
              >
                <input
                  name="handle"
                  type="text"
                  defaultValue={member.handle ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<Fingerprint className={ic} />} label="NetID">
                <input
                  name="netId"
                  type="text"
                  defaultValue={member.netId ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<GraduationCap className={ic} />} label="Major">
                <input
                  name="major"
                  type="text"
                  defaultValue={member.major ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<GraduationCap className={ic} />}
                label="Class year"
              >
                <input
                  name="classYear"
                  type="number"
                  defaultValue={member.classYear?.toString() ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<MapPin className={ic} />} label="Hometown">
                <input
                  name="hometown"
                  type="text"
                  defaultValue={member.hometown ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<MapPinned className={ic} />} label="Based in">
                <BasedInField value={member} />
              </DetailEditRow>
              <DetailEditRow icon={<Cake className={ic} />} label="Birthday">
                <DateField
                  mode="date"
                  name="birthday"
                  defaultValue={birthdayInputValue(member.birthday)}
                  ariaLabel="Birthday"
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<Utensils className={ic} />}
                label="Dietary restrictions"
              >
                <textarea
                  name="dietaryRestrictions"
                  rows={2}
                  defaultValue={member.dietaryRestrictions ?? ""}
                  className="w-full resize-y"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<Mail className={ic} />}
                label="Email"
                infoTip={<InfoTip content="DALI and Dartmouth emails are managed by your institution." />}
              >
                <EmailListEdit
                  daliEmail={member.daliEmail}
                  dartmouthEmail={member.dartmouthEmail}
                  personalEmail={member.personalEmail}
                />
              </DetailEditRow>
              <DetailEditRow icon={<Phone className={ic} />} label="Phone">
                <input
                  name="phoneNumber"
                  type="text"
                  inputMode="tel"
                  defaultValue={member.phoneNumber ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<Globe className={ic} />}
                label="Personal site"
              >
                <input
                  name="personalSite"
                  type="url"
                  defaultValue={member.personalSite ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<Clock className={ic} />} label="Time zone">
                <TimeZoneField
                  name="timeZone"
                  defaultValue={member.timeZone ?? ""}
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<Github className={ic} />}
                label="GitHub username"
              >
                <input
                  name="githubUsername"
                  type="text"
                  defaultValue={member.githubUsername ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<Linkedin className={ic} />}
                label="LinkedIn URL"
              >
                <input
                  name="linkedinUrl"
                  type="url"
                  defaultValue={member.linkedinUrl ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
        </div>
        <CardEditControls editing onEdit={() => {}} onCancel={onClose} onSave={save} />
      </div>
    </Form>
  );
}

// ─── Contact card ────────────────────────────────────────────────────────────

const CONTACT_FIELDS = new Set([
  "phoneNumber",
  "personalEmail",
  "githubUsername",
  "linkedinUrl",
  "personalSite",
  "timeZone",
]);

const EDITOR_FIELDS = new Set([...ABOUT_FIELDS, ...CONTACT_FIELDS]);

// ─── Domains card ────────────────────────────────────────────────────────────

export function moreAboutRows(member: ProfileMember, includeEmpty = false) {
  return [
    { field: "netId", label: "NetID", value: member.netId },
    { field: "hometown", label: "Hometown", value: member.hometown },
    { field: "birthday", label: "Birthday", value: formatBirthday(member.birthday) },
    { field: "dietaryRestrictions", label: "Dietary", value: member.dietaryRestrictions },
  ].filter((r) => includeEmpty || Boolean(r.value));
}

function MoreAboutCard({ member, canEdit }: { member: ProfileMember; canEdit: boolean }) {
  const rows = moreAboutRows(member, canEdit);
  const [adding, setAdding] = useState<string | null>(null);
  if (rows.length === 0) return null;
  return (
    <article className="flex flex-1 flex-col overflow-hidden rounded-3xl bg-os-bg">
      <CardHeader title={`More about ${member.firstName}`} />
      <dl className="flex flex-1 flex-col justify-evenly px-6 pb-3">
        {rows.map((r) => (
          <div key={r.field} className="flex min-h-[45px] items-center justify-between gap-4 border-b border-os-container/60 py-3 text-sm leading-[18px] last:border-b-0">
            <dt className="shrink-0 text-os-grey">{r.label}</dt>
            <dd className="flex min-w-0 justify-end break-all text-right text-foreground">
              {r.value ??
                (adding === r.field ? (
                  <InlineFieldEditor member={member} field={r.field} label={r.label} onDone={() => setAdding(null)} />
                ) : (
                  <button type="button" onClick={() => setAdding(r.field)} className="font-semibold text-os-accent hover:underline">
                    + Add
                  </button>
                ))}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}

export function InlineFieldEditor({
  member,
  field,
  label,
  onDone,
}: {
  member: ProfileMember;
  field: string;
  label: string;
  onDone: () => void;
}) {
  const fetcher = useFetcher();
  const { formClass } = useOsChrome();
  const busy = fetcher.state !== "idle";
  const submitted = useRef(false);
  useEffect(() => {
    if (submitted.current && fetcher.state === "idle") onDone();
  }, [fetcher.state, onDone]);
  return (
    <fetcher.Form
      method="post"
      onSubmit={() => (submitted.current = true)}
      onKeyDown={(e) => e.key === "Escape" && onDone()}
      className={cn(formClass, "flex min-w-0 items-center gap-1.5")}
    >
      <input type="hidden" name="intent" value="profile" />
      <PersonalHiddenFields member={member} exclude={new Set([field])} />
      {field === "birthday" ? (
        <DateField mode="date" name="birthday" defaultValue="" ariaLabel={label} className="w-40" />
      ) : (
        <input name={field} type="text" aria-label={label} autoFocus className="w-40 min-w-0" />
      )}
      <Button type="button" variant="secondary" size="xs" onClick={onDone} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" size="xs" disabled={busy} className="!bg-foreground !text-os-bg hover:!opacity-90">
        Save
      </Button>
    </fetcher.Form>
  );
}

export function DomainsCard({
  memberName,
  levelUpRequest,
  roleLabels = [],
  eligibilities,
  allDomains,
  canManage,
  isSelf = false,
  allowedLevels,
}: {
  memberName: string;
  isSelf?: boolean;
  levelUpRequest: LevelUpRequest | null;
  roleLabels?: string[];
  eligibilities: ProfileMember["domainEligibilities"];
  allDomains: Array<{ id: string; displayName: string }>;
  canManage: boolean;
  allowedLevels: readonly Level[];
}) {
  const assignedDomainIds = new Set(eligibilities.map((e) => e.domain.id));
  const available = allDomains.filter((d) => !assignedDomainIds.has(d.id));
  const canAdd = canManage && !isSelf;
  const requestedOn = levelUpRequest ? eligibilities.find((e) => e.level !== "P3")?.id : undefined;

  return (
    <article className="rounded-3xl bg-os-bg overflow-hidden h-full">
      <CardHeader
        title="Roles"
      />
      <div className="px-6 pb-5 flex flex-col gap-2.5">
        {roleLabels.map((r) => (
          <div key={r} className={LIST_ROW}>
            <span className="text-sm font-medium text-foreground">{r}</span>
          </div>
        ))}
        {eligibilities.length === 0 && !canAdd && (
          <p className="text-sm text-os-muted italic">
            No domain eligibilities yet.
          </p>
        )}
        {eligibilities.map((e) => (
          <EligibilityRow
            key={e.id}
            eligibility={e}
            canManage={canManage}
            isSelf={isSelf}
            allowedLevels={allowedLevels}
            request={e.id === requestedOn ? levelUpRequest ?? undefined : undefined}
            memberName={memberName}
          />
        ))}
        {canAdd && available.length > 0 && (
          <AddEligibility domains={available} allowedLevels={allowedLevels} />
        )}
        {canAdd &&
          available.length === 0 &&
          eligibilities.length === allDomains.length && (
            <p className="text-xs text-os-muted">
              All active domains are assigned.
            </p>
          )}
      </div>
    </article>
  );
}

// ─── Work experience card ────────────────────────────────────────────────────

function WorkExperienceCard({
  memberId,
  experiences,
  canEdit,
  isSelf,
  resume,
}: {
  memberId: string;
  experiences: WorkExperienceItem[];
  canEdit: boolean;
  isSelf: boolean;
  resume: ProfilePageData["resume"];
}) {
  // null = closed, "new" = adding, an item = editing it.
  const [editing, setEditing] = useState<WorkExperienceItem | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const importEnabled = useFeatureFlag("work-history-import");
  const remove = useFetcher();
  const { confirm } = useDialog();

  async function onDelete(w: WorkExperienceItem) {
    const ok = await confirm({
      title: "Remove this job?",
      description: `${w.position} at ${w.company}`,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) remove.submit({ intent: "delete-experience", experienceId: w.id }, { method: "post" });
  }

  return (
    <article className="overflow-hidden rounded-3xl bg-os-bg">
      <CardHeader
        title="Work experience"
        trailing={
          canEdit && (
            <div className="flex items-center gap-1.5">
              {importEnabled && isSelf && (
                <button type="button" onClick={() => setImporting(true)} className={CARD_PILL_CLASS}>
                  <Upload className="w-3 h-3" />
                  Import
                </button>
              )}
              <button type="button" onClick={() => setEditing("new")} className={CARD_PILL_CLASS}>
                + Add
              </button>
            </div>
          )
        }
      />
      {importEnabled && resume && (
        <ResumeLine memberId={memberId} resume={resume} isSelf={isSelf} />
      )}
      <div className="px-6 pb-5">
        {experiences.length === 0 ? (
          <p className="text-sm text-os-muted italic">Nothing here yet</p>
        ) : (
          experiences.map((w) => (
            <div
              key={w.id}
              className="flex items-start gap-4 border-b border-os-container py-3 last:border-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{w.position}</p>
                <p className="text-sm text-foreground">{w.company}</p>
                <p className="mt-0.5 text-[13px] text-os-grey">
                  {[formatMonthRange(w.startMonth, w.endMonth), w.location, workModeLabel(w.workMode)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {w.description && (
                  <p className="mt-1.5 whitespace-pre-line text-sm text-foreground">{w.description}</p>
                )}
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center">
                  <IconButton label="Edit" icon={Pencil} onClick={() => setEditing(w)} />
                  <IconButton
                    label="Remove"
                    icon={Trash2}
                    tone="destructive"
                    onClick={() => void onDelete(w)}
                  />
                </div>
              )}
            </div>
          ))
        )}
      </div>
      {editing && (
        <WorkExperienceModal
          experience={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {importing && (
        <ImportWorkHistoryModal
          memberId={memberId}
          existing={experiences}
          onClose={() => setImporting(false)}
        />
      )}
    </article>
  );
}

const CARD_PILL_CLASS =
  "inline-flex items-center gap-1 text-sm font-semibold text-os-accent hover:underline";

const RESUME_ACTION_CLASS = "font-semibold text-os-grey hover:text-foreground transition-colors";

function ResumeLine({
  memberId,
  resume,
  isSelf,
}: {
  memberId: string;
  resume: NonNullable<ProfilePageData["resume"]>;
  isSelf: boolean;
}) {
  const revalidator = useRevalidator();
  const { confirm } = useDialog();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/members/${memberId}/resume`;

  async function send(init: RequestInit): Promise<void> {
    setBusy(true);
    try {
      const res = await fetch(endpoint, init);
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(data?.error ?? "Something went wrong. Try again.");
        return;
      }
      void revalidator.revalidate();
    } finally {
      setBusy(false);
    }
  }

  function replace(file: File | undefined) {
    if (!file) return;
    const body = new FormData();
    body.set("file", file);
    void send({ method: "POST", body });
  }

  async function remove() {
    const ok = await confirm({
      title: "Remove your resume?",
      description: resume.fileName,
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) void send({ method: "DELETE" });
  }

  return (
    <div className="flex items-center gap-2 px-5 pb-3 text-[13px] text-os-grey">
      <FileText className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 truncate text-foreground">{resume.fileName}</span>
      <span className="shrink-0">Uploaded {formatUploadedAt(resume.uploadedAt)}</span>
      <a href={endpoint} target="_blank" rel="noreferrer" className={RESUME_ACTION_CLASS}>
        View
      </a>
      {isSelf && (
        <>
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className={RESUME_ACTION_CLASS}>
            Replace
          </button>
          <button type="button" disabled={busy} onClick={() => void remove()} className={RESUME_ACTION_CLASS}>
            Remove
          </button>
          <input
            ref={inputRef}
            type="file"
            accept=".pdf"
            aria-label="Replace resume"
            className="sr-only"
            onChange={(e) => {
              replace(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </>
      )}
    </div>
  );
}

function formatUploadedAt(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function WorkExperienceModal({
  experience,
  onClose,
}: {
  experience: WorkExperienceItem | null;
  onClose: () => void;
}) {
  const fetcher = useFetcher<{ error?: string } | null>();
  const { formClass } = useOsChrome();
  const [values, setValues] = useState<WorkExperienceFieldValues>({
    company: experience?.company ?? "",
    position: experience?.position ?? "",
    description: experience?.description ?? "",
    location: experience?.location ?? "",
    workMode: experience?.workMode ?? "",
    startMonth: experience?.startMonth ?? "",
    endMonth: experience?.endMonth ?? "",
    current: experience ? experience.endMonth === null : false,
  });
  const busy = fetcher.state !== "idle";

  // The action answers null on success and { error } otherwise.
  const submitted = useRef(false);
  useEffect(() => {
    if (fetcher.state !== "idle") {
      submitted.current = true;
    } else if (submitted.current) {
      submitted.current = false;
      if (!fetcher.data?.error) onClose();
    }
  }, [fetcher.state, fetcher.data, onClose]);

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy="work-experience-title"
      disableEscape={busy}
      containerClassName={modalCardClass("max-w-lg")}
    >
      <ModalHeader
        titleId="work-experience-title"
        title={experience ? "Edit job" : "Add job"}
        onClose={onClose}
      />
      <fetcher.Form method="post" className={cn("flex flex-col gap-4", formClass)}>
        <input type="hidden" name="intent" value="save-experience" />
        {experience && <input type="hidden" name="experienceId" value={experience.id} />}
        {fetcher.data?.error && (
          <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {fetcher.data.error}
          </p>
        )}

        <WorkExperienceFields
          value={values}
          onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
        />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Save
          </Button>
        </div>
      </fetcher.Form>
    </Modal>
  );
}

// ─── Groups card ─────────────────────────────────────────────────────────────

function WalletPassRow({
  wallet,
  isSelf,
  canRevoke,
}: {
  wallet: { apple: boolean; google: boolean } | null;
  isSelf: boolean;
  canRevoke: boolean;
}) {
  const revokeFetcher = useFetcher<{ error?: string } | null>();
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const confirmSubmit = useConfirmSubmit();
  const revoking = revokeFetcher.state !== "idle";

  async function addToGoogle() {
    setGoogleBusy(true);
    setGoogleError(null);
    try {
      const res = await fetch("/api/wallet/google/save-url", {
        credentials: "include",
      });
      const body = (await res.json().catch(() => null)) as
        | { url?: string; error?: string }
        | null;
      if (res.ok && body?.url) {
        window.open(body.url, "_blank", "noopener");
      } else {
        setGoogleError(body?.error ?? "Couldn't build the Google Wallet link.");
      }
    } catch {
      setGoogleError("Network error — try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

  const canAdd = isSelf && !!wallet && (wallet.apple || wallet.google);
  const ADD_LINK = "font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2.5 rounded-2xl bg-os-id-chip px-3.5 py-2.5 text-os-id-chip-ink">
        <Wallet className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[13px] font-bold leading-[18px]">Meeting check-in pass</span>
          {(canAdd || (isSelf && wallet)) && <span className="text-[11px] leading-[14px] opacity-70">
            {canAdd ? (
              <>
                Add to{" "}
                {wallet.apple && (
                  <a href="/api/wallet/apple/pass" className={ADD_LINK}>
                    Apple Wallet
                  </a>
                )}
                {wallet.apple && wallet.google && " or "}
                {wallet.google && (
                  <button type="button" onClick={() => void addToGoogle()} disabled={googleBusy} className={ADD_LINK}>
                    {googleBusy ? "Opening…" : "Google Wallet"}
                  </button>
                )}
              </>
            ) : isSelf && wallet ? (
              "Wallet passes aren't set up on this server yet"
            ) : null}
          </span>}
          {canRevoke && (
          <revokeFetcher.Form
            method="post"
            onSubmit={confirmSubmit(
              isSelf
                ? {
                    title: "Reset your wallet pass?",
                    description:
                      "Your current pass stops working until you re-add it. Anyone holding a copy of the old one can't check in with it.",
                    confirmLabel: "Reset pass",
                    tone: "destructive",
                  }
                : {
                    title: "Revoke this member's wallet pass?",
                    description:
                      "Their current pass stops working immediately. They can add a new one from their own settings.",
                    confirmLabel: "Revoke pass",
                    tone: "destructive",
                  },
            )}
          >
            <input type="hidden" name="intent" value="revoke-wallet-pass" />
            <button
              type="submit"
              disabled={revoking}
              className="self-start pt-0.5 text-xs font-semibold text-destructive underline underline-offset-2 disabled:opacity-50"
            >
              {revoking ? (isSelf ? "Resetting…" : "Revoking…") : isSelf ? "Reset" : "Revoke"}
            </button>
          </revokeFetcher.Form>
        )}
        </div>

      </div>
      {(googleError || revokeFetcher.data?.error) && (
        <p className="text-xs text-destructive">{googleError ?? revokeFetcher.data?.error}</p>
      )}
    </div>
  );
}

/** A row in one of those lists — a link or a fact, on the card's well. */
const LIST_ROW =
  "flex items-center justify-between gap-2 rounded-xl bg-os-card px-4 py-2 text-sm";

// Core-only inline level editor for one project assignment. Posts to the same
// resource route the project hub used to call; the guards (eligibility ceiling,
// mentee-blocked demotion) are enforced server-side and previewed here.
const LEVEL_OPTIONS: ("P1" | "P2" | "P3")[] = ["P1", "P2", "P3"];
const LEVEL_RANK: Record<"P1" | "P2" | "P3", number> = { P1: 1, P2: 2, P3: 3 };

function ProfileLevelEditor({
  assignment,
}: {
  assignment: ProfileProjectAssignment;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const ceilingRank = assignment.eligibilityLevel
    ? LEVEL_RANK[assignment.eligibilityLevel as "P1" | "P2" | "P3"]
    : 0;
  const currentRank = LEVEL_RANK[assignment.level as "P1" | "P2" | "P3"];
  const blockedByMentees = assignment.activeMenteeCount > 0;

  const value =
    (fetcher.formData?.get("level") as string | null) ?? assignment.level;
  const busy = fetcher.state !== "idle";
  const error = fetcher.data?.error;

  function disabledReason(opt: "P1" | "P2" | "P3"): string | null {
    if (opt === assignment.level) return null;
    if (LEVEL_RANK[opt] > ceilingRank) {
      return assignment.eligibilityLevel
        ? `Eligible only up to ${assignment.eligibilityLevel} in ${assignment.domain.name}. Promote first.`
        : `No ${assignment.domain.name} eligibility. Promote first.`;
    }
    if (blockedByMentees && LEVEL_RANK[opt] < currentRank) {
      return `Mentoring ${assignment.activeMenteeCount} mentee${assignment.activeMenteeCount === 1 ? "" : "s"}. Reassign first.`;
    }
    return null;
  }

  return (
    <span className="inline-flex items-center gap-1">
      <Select
        ariaLabel={`Assignment level in ${assignment.domain.name}`}
        value={value}
        disabled={busy}
        onChange={(next) => {
          if (next === assignment.level) return;
          fetcher.submit(
            { level: next },
            {
              method: "post",
              action: `/api/projects/assignments/${assignment.id}/level`,
              encType: "application/json",
            },
          );
        }}
        options={LEVEL_OPTIONS.map((opt) => {
          const reason = disabledReason(opt);
          return {
            value: opt,
            label: `${opt}${reason ? " (locked)" : ""}`,
            description: reason ?? undefined,
            disabled: reason !== null,
          };
        })}
        buttonClassName="inline-flex items-center gap-1 rounded-full bg-os-card px-2.5 py-1 text-xs font-bold leading-4 text-foreground transition-colors hover:bg-os-card-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
      />
      {error && (
        <span className="text-[10px] leading-tight text-destructive" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

// ─── Education (self + Core viewers only — loader sends null otherwise) ─────

export function EligibilityRow({
  eligibility,
  canManage,
  allowedLevels,
  request,
  memberName = "",
  isSelf = false,
}: {
  eligibility: ProfileMember["domainEligibilities"][number];
  canManage: boolean;
  /** Your own profile: the level controls are Core's, shown only when
   *  looking at someone else. */
  isSelf?: boolean;
  allowedLevels: readonly Level[];
  request?: LevelUpRequest;
  memberName?: string;
}) {
  const [viewing, setViewing] = useState(false);
  const setFetcher = useFetcher();
  const removeFetcher = useFetcher();
  const confirmSubmit = useConfirmSubmit();
  const levelIndex = allowedLevels.indexOf(eligibility.level as Level);
  const setLevel = (level: Level) => {
    const fd = new FormData();
    fd.set("intent", "set-eligibility-level");
    fd.set("domainId", eligibility.domain.id);
    fd.set("level", level);
    setFetcher.submit(fd, { method: "post" });
  };
  const rank = LEVEL_LADDER.findIndex((l) => l.level === eligibility.level) + 1;
  const next = request && rank < LEVEL_LADDER.length ? LEVEL_LADDER[rank] : undefined;
  const prev = rank > 1 ? LEVEL_LADDER[rank - 2] : undefined;
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl bg-os-card px-4 py-3">
      {next && viewing && (
        <LevelUpModal
          memberName={memberName}
          request={request!}
          from={LEVEL_LADDER[rank - 1]}
          to={next}
          prev={prev}
          busy={setFetcher.state !== "idle"}
          canDecide={canManage && !isSelf}
          onClose={() => setViewing(false)}
          onSet={(level) => {
            setLevel(level);
            setViewing(false);
          }}
        />
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-[15px] font-extrabold leading-5 text-foreground">
          {eligibility.domain.displayName}
        </span>
        <span className="text-[13px] leading-4 text-os-grey">
          {rank > 0 ? `Level ${rank} of ${LEVEL_LADDER.length}` : eligibility.level}
        </span>
      </div>
      <div className="flex items-center gap-1.5" aria-hidden>
        {LEVEL_LADDER.map((l, i) => (
          <span
            key={l.level}
            className={cn(
              "h-2 flex-1 rounded-sm",
              i < rank ? "bg-foreground" : next?.level === l.level ? "bg-os-amber" : "bg-os-container",
            )}
          />
        ))}
      </div>
      <div className="flex justify-between gap-2 text-xs leading-4">
        {LEVEL_LADDER.map((l) =>
          next?.level === l.level ? (
            <span key={l.level} className="flex flex-col items-end gap-0.5">
              <span className="font-extrabold text-os-amber">{l.level} · requested</span>
              <button type="button" onClick={() => setViewing(true)} className="font-semibold text-os-accent underline underline-offset-2">
                View response
              </button>
            </span>
          ) : (
            <span
              key={l.level}
              className={l.level === eligibility.level ? "font-extrabold text-foreground" : "text-os-grey"}
            >
              {l.level} {l.name}
            </span>
          ),
        )}
      </div>
      {canManage && !isSelf && (
        <div className="flex items-center gap-1 border-t border-os-container pt-2">
          <Button
            variant="secondary"
            size="xs"
            disabled={levelIndex <= 0 || setFetcher.state !== "idle"}
            onClick={() => setLevel(allowedLevels[levelIndex - 1])}
          >
            Demote
          </Button>
          <Button
            variant="secondary"
            size="xs"
            disabled={levelIndex < 0 || levelIndex >= allowedLevels.length - 1 || setFetcher.state !== "idle"}
            onClick={() => setLevel(allowedLevels[levelIndex + 1])}
          >
            Promote
          </Button>
          <removeFetcher.Form
            method="post"
            className="ml-auto inline"
            onSubmit={confirmSubmit({
              title: `Remove ${eligibility.domain.displayName} eligibility?`,
              description:
                "This member will no longer be eligible to be staffed in this domain. You can add it back later.",
              confirmLabel: "Remove",
              tone: "destructive",
            })}
          >
            <input type="hidden" name="intent" value="remove-eligibility" />
            <input type="hidden" name="eligibilityId" value={eligibility.id} />
            <Button type="submit" variant="ghost" size="xs" className="hover:text-destructive">
              Remove
            </Button>
          </removeFetcher.Form>
        </div>
      )}
    </div>
  );
}

function LevelUpModal({
  memberName,
  request,
  from,
  to,
  prev,
  busy,
  canDecide,
  onClose,
  onSet,
}: {
  memberName: string;
  canDecide: boolean;
  request: LevelUpRequest;
  from: (typeof LEVEL_LADDER)[number];
  to: (typeof LEVEL_LADDER)[number];
  prev?: (typeof LEVEL_LADDER)[number];
  busy: boolean;
  onClose: () => void;
  onSet: (level: Level) => void;
}) {
  const submitted = new Date(request.submittedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return (
    <Modal open onClose={onClose} labelledBy="level-up-title" containerClassName={modalCardClass("max-w-[480px]")}>
      <ModalHeader titleId="level-up-title" title="Level-up request" onClose={onClose} />
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Avatar name={memberName} size="md" photoUrl={null} />
          <div className="flex flex-col">
            <span className="text-base font-bold text-foreground">{memberName}</span>
            <span className="text-[13px] text-os-grey">{submitted}</span>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl bg-os-card px-3.5 py-3 text-[15px]">
          <span className="text-os-grey">{from.level} {from.name}</span>
          <ArrowRight className="size-4 text-foreground" aria-hidden />
          <span className="font-extrabold text-foreground">{to.level} {to.name}</span>
        </div>
        <dl className="flex flex-col">
          {request.answers.map((a, i) => (
            <div key={i} className="flex flex-col gap-1 border-b border-os-container/60 py-3 last:border-b-0">
              <dt className="text-[13px] font-bold text-os-grey">{a.label}</dt>
              <dd className={cn("text-[15px] leading-[22px]", a.value ? "text-foreground" : "text-os-muted")}>
                {a.value || "No answer"}
              </dd>
            </div>
          ))}
        </dl>
        {canDecide && <div className="flex items-center gap-2">
          <Link to="/core/level-up" className="mr-auto text-sm font-semibold text-os-accent underline underline-offset-2">
            Open in Core
          </Link>
          {prev && (
            <Button variant="secondary" disabled={busy} onClick={() => onSet(prev.level)}>
              Demote to {prev.level}
            </Button>
          )}
          <Button disabled={busy} onClick={() => onSet(to.level)}>
            Promote to {to.level}
          </Button>
        </div>}
      </div>
    </Modal>
  );
}

const LEVEL_LADDER = [
  { level: "P1", name: "Learner" },
  { level: "P2", name: "Doer" },
  { level: "P3", name: "Mentor" },
] as const;

function AddEligibility({
  domains,
  allowedLevels,
}: {
  domains: Array<{ id: string; displayName: string }>;
  allowedLevels: readonly Level[];
}) {
  const { fieldLabel, formClass } = useOsChrome();
  const fetcher = useFetcher();
  const [open, setOpen] = useState(false);
  const [domainId, setDomainId] = useState("");
  const [level, setLevel] = useState<Level>("P1");
  const submitting = fetcher.state !== "idle";
  const wasSubmitting = useRef(false);

  useEffect(() => {
    if (submitting) {
      wasSubmitting.current = true;
    } else if (wasSubmitting.current) {
      wasSubmitting.current = false;
      setOpen(false);
      setDomainId("");
      setLevel("P1");
    }
  }, [submitting]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 rounded-2xl border-2 border-dashed !border-os-container-hi px-4 py-2 text-sm font-bold text-os-accent transition-colors hover:bg-os-card"
      >
        <Plus className="size-4" aria-hidden />
        Add role
      </button>
    );
  }

  return (
    <fetcher.Form method="post" className={cn("flex flex-col gap-3", formClass)}>
      <input type="hidden" name="intent" value="add-eligibility" />
      <div className="flex items-end gap-2">
      <label className={cn(fieldLabel, "min-w-0 flex-1")}>
        <span>Domain</span>
        <Select
          name="domainId"
          value={domainId as string}
          onChange={(v) => setDomainId(v)}
          placeholder="Select a domain…"
          required
          options={domains.map((d) => ({ value: d.id, label: d.displayName }))}
        />
      </label>
      <label className={fieldLabel}>
        <span>Level</span>
        <Select
          name="level"
          value={level}
          onChange={(v) => setLevel(v as Level)}
          options={allowedLevels.map((l) => ({ value: l, label: l }))}
        />
      </label>
      </div>
      <div className="flex items-center justify-end gap-2">
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setDomainId("");
        }}
        className="px-3.5 py-1.5 text-[13px] font-semibold text-os-grey hover:text-foreground"
      >
        Cancel
      </button>
      <Tooltip
        content={!domainId ? "Select a domain first." : undefined}
        variant="rich"
      >
        <span>
          <button
            type="submit"
            disabled={submitting || !domainId}
            className={buttonClasses("primary", "sm")}
          >
            Add
          </button>
        </span>
      </Tooltip>
      </div>
    </fetcher.Form>
  );
}

// ─── Email list edit ─────────────────────────────────────────────────────────

function EmailListEdit({
  daliEmail,
  dartmouthEmail,
  personalEmail,
}: {
  daliEmail: string | null;
  dartmouthEmail: string | null;
  personalEmail: string | null;
}) {
  const [entries, setEntries] = useState<string[]>(
    personalEmail ? [personalEmail] : [],
  );

  function add() {
    setEntries((prev) => [...prev, ""]);
  }

  function remove(i: number) {
    setEntries((prev) => prev.filter((_, idx) => idx !== i));
  }

  function update(i: number, val: string) {
    setEntries((prev) => prev.map((e, idx) => (idx === i ? val : e)));
  }

  const locked = [daliEmail, dartmouthEmail].filter(Boolean) as string[];

  return (
    <div className="flex flex-col gap-1.5">
      {locked.map((email) => (
        <div
          key={email}
          className="flex items-center gap-2 rounded-os-item bg-os-well px-3 py-1.5 text-sm text-os-grey"
        >
          <Lock className="w-3 h-3 shrink-0" />
          <span className="truncate">{email}</span>
        </div>
      ))}
      {entries.map((email, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input
            name="personalEmail"
            type="email"
            value={email}
            onChange={(e) => update(i, e.target.value)}
            className="w-full"
          />
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label="Remove email"
            className="shrink-0 text-os-muted hover:text-destructive transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={add}
        className="self-start inline-flex items-center gap-1 text-[12px] font-medium text-os-muted hover:text-foreground transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
        Add email
      </button>
    </div>
  );
}

// ─── Field plumbing ─────────────────────────────────────────────────────────

function memberEmails(member: ProfileMember): string[] {
  return [member.daliEmail, member.dartmouthEmail, member.personalEmail].filter(
    (e): e is string => Boolean(e),
  );
}

function timeZoneOptions(): string[] {
  const supportedValuesOf = (
    Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf;
  try {
    const zones = supportedValuesOf?.("timeZone");
    if (zones && zones.length) return zones;
  } catch {
    // fall through to the single-zone fallback
  }
  return [APPLICATION_TZ];
}

function TimeZoneField({
  name,
  defaultValue,
}: {
  name: string;
  defaultValue: string;
}) {
  const zones = timeZoneOptions();
  const options =
    defaultValue && !zones.includes(defaultValue) ? [defaultValue, ...zones] : zones;
  return (
    <select
      name={name}
      defaultValue={defaultValue}
      aria-label="Time zone"
      className="w-full"
    >
      <option value="">Not set</option>
      {options.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, " ")}
        </option>
      ))}
    </select>
  );
}

function formatBirthday(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function birthdayInputValue(value: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

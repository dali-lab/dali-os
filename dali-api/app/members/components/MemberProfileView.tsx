import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Form,
  Link,
  useFetcher,
  useLocation,
  useRevalidator,
  useSearchParams,
  useSubmit,
} from "react-router";
import { Combobox, Menu, Select } from "~/components/ui/floating";
import {
  ArrowRight,
  AtSign,
  Cake,
  Clock,
  FileText,
  Fingerprint,
  Github,
  Globe,
  GraduationCap,
  Linkedin,
  Lock,
  Mail,
  MapPin,
  MapPinned,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  Trash2,
  Upload,
  User as UserIcon,
  Utensils,
  Wallet,
  X,
} from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PresenceBar } from "~/components/collab/PresenceBar";
import {
  DetailEditRow,
  OS_DETAIL_ICON,
  PageTabRow,
} from "~/components/os-page";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { BasedInField } from "./BasedInField";
import { ProfileRequestCta } from "./ProfileRequestButtons";
import type { LevelUpRequest } from "~/members/lib/level-up-request.server";
import { ProfileIdCard } from "./ProfileIdCard";
import { CARD_PRESSABLE, TEXT_ACTION, TOUCH_TARGET } from "./profile-styles";
import { ProfileMentorshipTab } from "./ProfileMentorship";
import { AchievementsBlock } from "./AchievementsBlock";
import { HistoryTimeline, StandingCard } from "./ProfileActivity";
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
import { WarningCaseSection } from "~/mentorship/components/WarningCaseSection";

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
    pendingReviews,
    isSelf,
    resume,
    coffeeChatSent,
    resumeReviewSent,
    openTo,
    canEdit,
    canEditWork,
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
  const [editingAbout, setEditingAbout] = useState(false);
  const editableAssignments = new Map(data.editableAssignments.map((a) => [a.id, a]));
  const openWarnings = data.warningCase?.warnings.filter((w) => w.status === "open").length ?? 0;

  const page = (
    <div className="flex flex-col gap-3">
      <PresenceBar className="self-end" />

      <div className="@container grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] 2xl:grid-cols-[320px_minmax(0,1fr)] 2xl:gap-8">
      <ProfileIdCard
        member={member}
        photoUrlResolved={photoUrlResolved}
        canEdit={canEdit}
        isSelf={isSelf}
        isStaff={isStaff}
        isAlumni={isAlumni}
        groups={canSeeGroups ? groups : []}
        presenceState={presence?.state ?? null}
        presenceLabel={presenceLabel}
        presencePending={presence === undefined}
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

      <Modal open={editingAbout && canEdit} onClose={() => setEditingAbout(false)} labelledBy="edit-profile-title" containerClassName={cn(modalCardClass("max-w-xl"), "flex flex-col")}>
        <ModalHeader titleId="edit-profile-title" title="Edit profile" onClose={() => setEditingAbout(false)} />
        <AboutEditor member={member} onClose={() => setEditingAbout(false)} />
      </Modal>

      <div className="flex min-w-0 flex-col lg:h-[calc(100dvh-9.5rem)] lg:min-h-[480px]">
      <div className="shrink-0">
      <PageTabRow
        label="Profile sections"
        variant="pill"
        tabs={TABS.filter((t) => t !== "mentorship" || mentorship).map((t) => ({
          label: TAB_LABELS[t],
          id: `profile-tab-${t}`,
          controls: "profile-tabpanel",
          count: t === "activity" && openWarnings > 0 ? openWarnings : undefined,
          active: tab === t,
          onClick: () => setTab(t),
        }))}
      />
      </div>

      {actionError && (
        <div className="mt-3 rounded-os-item bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {actionError}
        </div>
      )}

      {/* One well for every tab, with a floor under it so a short tab doesn't
          collapse the page under your scroll offset — same as the project
          page's tab body. */}
      <div
        role="tabpanel"
        id="profile-tabpanel"
        aria-labelledby={`profile-tab-${tab}`}
        className="flex min-h-[25vh] flex-col gap-4 pt-4 no-scrollbar os-scroll-fade overscroll-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
      >
        {tab === "profile" && (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <WorkExperienceCard
              memberId={member.id}
              experiences={member.workExperiences}
              canEdit={canEditWork}
              isSelf={isSelf}
              resume={resume}
            />
            <div
              className={cn(
                "flex flex-col gap-4 empty:hidden",
                !showsWorkCard(member.workExperiences, canEditWork, resume) && "xl:col-span-2",
              )}
            >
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
              <MoreAboutCard member={member} />
            </div>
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

            {isSelf && pendingReviews > 0 && (
              <Link
                to="/hiring?view=reviews"
                className={cn("flex items-center gap-2 rounded-os-card bg-os-card px-5 py-3 text-sm text-foreground hover:bg-os-card-hover", CARD_PRESSABLE)}
              >
                <MessageSquare className="size-4 text-os-grey" aria-hidden />
                {`${pendingReviews} review${pendingReviews === 1 ? "" : "s"} in progress`}
              </Link>
            )}

            {compliance ? (
              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                <StandingCard compliance={compliance} isSelf={isSelf} termCode={data.termCode} />
                <HistoryTimeline
                  groups={data.history}
                  plain
                  renderTrailing={
                    canManageEligibility && !isSelf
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

// ─── Profile card helpers ────────────────────────────────────────────────────

const PROFILE_CARD = "overflow-hidden rounded-os-card bg-os-card";

function CardHeader({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const { sectionTitle } = useOsChrome();
  return (
    <div className="flex min-h-7 items-center gap-3 px-5 pt-5 pb-1">
      <h3 className={cn(sectionTitle, "flex-1")}>{title}</h3>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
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

// ─── Edit profile ───────────────────────────────────────────────────────────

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

export function AboutEditor({ member, onClose }: { member: ProfileMember; onClose: () => void }) {
  const submit = useSubmit();
  const formRef = useRef<HTMLFormElement | null>(null);
  const { formClass } = useOsChrome();
  const ic = OS_DETAIL_ICON;
  const fid = useId();

  function save() {
    if (formRef.current) submit(formRef.current);
    onClose();
  }

  return (
    <Form method="post" ref={formRef} className="flex min-h-0 flex-col">
      <input type="hidden" name="intent" value="profile" />
      <PersonalHiddenFields member={member} exclude={EDITOR_FIELDS} />
      <div className="flex min-h-0 flex-col gap-3">
        <div
          data-testid="edit-profile-fields"
          className={cn(formClass, "grid min-h-0 grid-cols-1 overflow-y-auto overscroll-contain os-scroll-fade sm:grid-cols-[max-content_1fr]")}
        >
              <DetailEditRow icon={<UserIcon className={ic} />} label="Pronouns" htmlFor={`${fid}-pronouns`}>
                <input
                  id={`${fid}-pronouns`}
                  name="pronouns"
                  type="text"
                  defaultValue={member.pronouns ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<AtSign className={ic} />} label="Handle" htmlFor={`${fid}-handle`}>
                <input
                  id={`${fid}-handle`}
                  name="handle"
                  type="text"
                  defaultValue={member.handle ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<Fingerprint className={ic} />} label="NetID" htmlFor={`${fid}-netId`}>
                <input
                  id={`${fid}-netId`}
                  name="netId"
                  type="text"
                  defaultValue={member.netId ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<GraduationCap className={ic} />} label="Major" htmlFor={`${fid}-major`}>
                <input
                  id={`${fid}-major`}
                  name="major"
                  type="text"
                  defaultValue={member.major ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<GraduationCap className={ic} />}
                label="Class year"
                htmlFor={`${fid}-classYear`}
              >
                <input
                  id={`${fid}-classYear`}
                  name="classYear"
                  type="number"
                  defaultValue={member.classYear?.toString() ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow icon={<MapPin className={ic} />} label="Hometown" htmlFor={`${fid}-hometown`}>
                <input
                  id={`${fid}-hometown`}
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
                htmlFor={`${fid}-dietaryRestrictions`}
              >
                <textarea
                  id={`${fid}-dietaryRestrictions`}
                  name="dietaryRestrictions"
                  rows={2}
                  defaultValue={member.dietaryRestrictions ?? ""}
                  className="w-full resize-y"
                />
              </DetailEditRow>
              <DetailEditRow icon={<Mail className={ic} />} label="Email">
                <EmailListEdit
                  daliEmail={member.daliEmail}
                  dartmouthEmail={member.dartmouthEmail}
                  personalEmail={member.personalEmail}
                />
              </DetailEditRow>
              <DetailEditRow icon={<Phone className={ic} />} label="Phone" htmlFor={`${fid}-phoneNumber`}>
                <input
                  id={`${fid}-phoneNumber`}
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
                htmlFor={`${fid}-personalSite`}
              >
                <input
                  id={`${fid}-personalSite`}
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
                htmlFor={`${fid}-githubUsername`}
              >
                <input
                  id={`${fid}-githubUsername`}
                  name="githubUsername"
                  type="text"
                  defaultValue={member.githubUsername ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
              <DetailEditRow
                icon={<Linkedin className={ic} />}
                label="LinkedIn URL"
                htmlFor={`${fid}-linkedinUrl`}
              >
                <input
                  id={`${fid}-linkedinUrl`}
                  name="linkedinUrl"
                  type="url"
                  defaultValue={member.linkedinUrl ?? ""}
                  className="w-full"
                />
              </DetailEditRow>
        </div>
        <div data-testid="edit-profile-footer" className="flex shrink-0 items-center justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>
            Save
          </Button>
        </div>
      </div>
    </Form>
  );
}

const CONTACT_FIELDS = new Set([
  "phoneNumber",
  "personalEmail",
  "githubUsername",
  "linkedinUrl",
  "personalSite",
  "timeZone",
]);

const EDITOR_FIELDS = new Set([...ABOUT_FIELDS, ...CONTACT_FIELDS]);

// ─── More about and roles ───────────────────────────────────────────────────

export function moreAboutRows(member: ProfileMember) {
  return [
    { field: "netId", label: "NetID", value: member.netId },
    { field: "hometown", label: "Hometown", value: member.hometown },
    { field: "birthday", label: "Birthday", value: formatBirthday(member.birthday) },
    { field: "dietaryRestrictions", label: "Dietary", value: member.dietaryRestrictions },
  ].filter((r) => Boolean(r.value));
}

export function MoreAboutCard({ member }: { member: ProfileMember }) {
  const rows = moreAboutRows(member);
  if (rows.length === 0) return null;
  return (
    <article className={PROFILE_CARD}>
      <CardHeader title={`More about ${member.firstName}`} />
      <dl className="flex flex-col px-5 pb-2">
        {rows.map((r) => (
          <div key={r.field} className="flex items-center justify-between gap-4 border-b border-os-container py-3 text-sm last:border-b-0">
            <dt className="shrink-0 text-os-grey">{r.label}</dt>
            <dd className="min-w-0 flex-1 wrap-anywhere text-right text-foreground">{r.value}</dd>
          </div>
        ))}
      </dl>
    </article>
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
  const [adding, setAdding] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (wasAdding.current && !adding) addRef.current?.focus();
    wasAdding.current = adding;
  }, [adding]);
  const assignedDomainIds = new Set(eligibilities.map((e) => e.domain.id));
  const available = allDomains.filter((d) => !assignedDomainIds.has(d.id));
  const canAdd = canManage && !isSelf && available.length > 0;
  const requestedOn = levelUpRequest ? eligibilities.find((e) => e.level !== "P3")?.id : undefined;

  if (roleLabels.length === 0 && eligibilities.length === 0 && !canAdd) return null;

  return (
    <article className={PROFILE_CARD}>
      <CardHeader
        title="Roles"
        trailing={
          canAdd &&
          !adding && (
            <button ref={addRef} type="button" aria-label="Add role" onClick={() => setAdding(true)} className={cn(CARD_PILL_CLASS, CARD_PRESSABLE)}>
              + Add
            </button>
          )
        }
      />
      <div className="flex flex-col px-5 pb-5">
        {roleLabels.map((r) => (
          <p key={r} className="border-b border-os-container py-3 text-sm font-medium text-foreground last:border-b-0">
            {r}
          </p>
        ))}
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
        {canAdd && adding && (
          <div className="pt-3">
            <AddEligibility domains={available} allowedLevels={allowedLevels} onDone={() => setAdding(false)} />
          </div>
        )}
      </div>
    </article>
  );
}

// ─── Work experience card ────────────────────────────────────────────────────

export function showsWorkCard(experiences: WorkExperienceItem[], canEdit: boolean, resume: ProfilePageData["resume"]) {
  return experiences.length > 0 || canEdit || !!resume;
}

export function WorkExperienceCard({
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

  if (!showsWorkCard(experiences, canEdit, resume)) return null;

  return (
    <article className={cn("@container", PROFILE_CARD)}>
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
      <ul className="flex flex-col px-5 pb-5">
        {experiences.map((w) => (
          <li key={w.id} className="flex flex-col gap-1.5 border-b border-os-container py-3 last:border-0 last:pb-0">
            <div className="flex items-start gap-3">
              <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-0.5 @sm:flex-row @sm:items-baseline">
                <div className="min-w-0 flex-1 wrap-anywhere">
                  <p className="text-sm font-semibold text-foreground">{w.position}</p>
                  <p className="text-sm text-os-grey">
                    {[w.company, w.location, workModeLabel(w.workMode)].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <p className="shrink-0 text-sm text-os-grey tabular-nums @sm:text-right">
                  {formatMonthRange(w.startMonth, w.endMonth)}
                </p>
              </div>
              {canEdit && (
                <div className="-my-1 flex shrink-0 items-center">
                  <IconButton label={`Edit ${w.position}`} icon={Pencil} onClick={() => setEditing(w)} className={ICON_TAP_AREA} />
                  <IconButton
                    label={`Remove ${w.position}`}
                    icon={Trash2}
                    tone="destructive"
                    onClick={() => void onDelete(w)}
                    className={ICON_TAP_AREA}
                  />
                </div>
              )}
            </div>
            {w.description && (
              <p className="whitespace-pre-line text-sm text-foreground wrap-anywhere">{w.description}</p>
            )}
          </li>
        ))}
      </ul>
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

// Grows a short text control's tap area to 44px tall on touch screens without moving anything.
const TAP_AREA = "relative touch:before:absolute touch:before:-inset-x-1.5 touch:before:-inset-y-[13px] touch:before:content-['']";

// The job row's paired icon buttons sit edge to edge, so they only grow taller.
const ICON_TAP_AREA = "relative touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-[9px] touch:before:content-['']";

const CARD_PILL_CLASS = cn(
  "inline-flex items-center gap-1 text-sm",
  TEXT_ACTION,
  TAP_AREA,
);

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
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-5 pb-3 text-[13px] text-os-grey">
      <span className="flex min-w-0 flex-1 basis-40 items-center gap-2">
        <FileText className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 truncate text-foreground" title={resume.fileName}>{resume.fileName}</span>
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>Uploaded {formatUploadedAt(resume.uploadedAt)}</span>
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
      </span>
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
          <p className="rounded-os-item bg-destructive/10 px-3 py-2 text-sm text-destructive">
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

// ─── Check-in pass and assignment levels ────────────────────────────────────

export function WalletPassRow({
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
      setGoogleError("Network error. Try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

  const LINK = cn("font-semibold underline underline-offset-2 hover:opacity-80 disabled:opacity-50", TAP_AREA);
  // Reset sits in the card's ink, not red: on the blue card red read at 2.3:1
  // and was the loudest thing there. The confirm dialog carries the warning.
  const QUIET_LINK = cn("font-medium underline underline-offset-2 hover:opacity-80 disabled:opacity-50", TAP_AREA);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm leading-[18px] text-os-id-ink">
        <span className="flex items-center gap-2.5">
          <Wallet className="size-[18px] shrink-0" aria-hidden />
          Check-in pass
        </span>
        {isSelf && wallet?.apple && (
          <a href="/api/wallet/apple/pass" className={LINK}>
            Apple Wallet
          </a>
        )}
        {isSelf && wallet?.google && (
          <button type="button" onClick={() => void addToGoogle()} disabled={googleBusy} className={LINK}>
            {googleBusy ? "Opening…" : "Google Wallet"}
          </button>
        )}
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
            <button type="submit" disabled={revoking} className={QUIET_LINK}>
              {revoking ? (isSelf ? "Resetting…" : "Revoking…") : isSelf ? "Reset" : "Revoke"}
            </button>
          </revokeFetcher.Form>
        )}
      </div>
      {(googleError || revokeFetcher.data?.error) && (
        <p className="text-xs text-destructive">{googleError ?? revokeFetcher.data?.error}</p>
      )}
    </div>
  );
}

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
        buttonClassName={cn(
          "inline-flex items-center gap-1 rounded-md bg-os-well px-2 py-1 text-xs font-medium leading-4 text-foreground transition-colors hover:bg-os-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40",
          TOUCH_TARGET,
        )}
      />
      {error && (
        <span className="text-[10px] leading-tight text-destructive" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

// ─── Domain ladder ──────────────────────────────────────────────────────────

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
  /** Your own profile: role changes are Core's, shown only on someone else. */
  isSelf?: boolean;
  allowedLevels: readonly Level[];
  request?: LevelUpRequest;
  memberName?: string;
}) {
  const [viewing, setViewing] = useState(false);
  const setFetcher = useFetcher();
  const removeFetcher = useFetcher();
  const { confirm } = useDialog();
  const { iconBtn } = useOsChrome();
  const domain = eligibility.domain.displayName;
  const levelIndex = allowedLevels.indexOf(eligibility.level as Level);
  const up = levelIndex >= 0 && levelIndex < allowedLevels.length - 1 ? allowedLevels[levelIndex + 1] : undefined;
  const down = levelIndex > 0 ? allowedLevels[levelIndex - 1] : undefined;
  const setLevel = (level: Level) => {
    const fd = new FormData();
    fd.set("intent", "set-eligibility-level");
    fd.set("domainId", eligibility.domain.id);
    fd.set("level", level);
    setFetcher.submit(fd, { method: "post" });
  };
  async function remove() {
    const ok = await confirm({
      title: `Remove ${domain}?`,
      description: "They can't be staffed in this domain until it's added back.",
      confirmLabel: "Remove",
      tone: "destructive",
    });
    if (ok) removeFetcher.submit({ intent: "remove-eligibility", eligibilityId: eligibility.id }, { method: "post" });
  }
  const rank = LEVEL_LADDER.findIndex((l) => l.level === eligibility.level) + 1;
  const next = request && rank < LEVEL_LADDER.length ? LEVEL_LADDER[rank] : undefined;
  const prev = rank > 1 ? LEVEL_LADDER[rank - 2] : undefined;
  const levelName = (level: Level) => LEVEL_LADDER.find((l) => l.level === level)?.name;
  const busy = setFetcher.state !== "idle" || removeFetcher.state !== "idle";
  return (
    <div className="flex flex-col gap-2.5 border-b border-os-container py-3 last:border-b-0">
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
      <div className="flex min-h-7 items-center gap-2">
        <span className="min-w-0 flex-1 text-sm font-semibold text-foreground">
          {domain}
          {rank === 0 && <span className="font-normal text-os-grey"> · {eligibility.level}</span>}
        </span>
        {canManage && !isSelf && (
          <Menu
            align="right"
            ariaLabel={`${domain} role`}
            trigger={
              <button type="button" aria-label={`Change ${domain} role`} disabled={busy} className={cn(iconBtn, ICON_TAP_AREA)}>
                <MoreHorizontal className="size-4" aria-hidden />
              </button>
            }
          >
            {up && <Menu.Item onSelect={() => setLevel(up)}>{`Promote to ${up} ${levelName(up) ?? ""}`.trim()}</Menu.Item>}
            {down && <Menu.Item onSelect={() => setLevel(down)}>{`Demote to ${down} ${levelName(down) ?? ""}`.trim()}</Menu.Item>}
            <Menu.Item destructive onSelect={() => void remove()}>
              {`Remove from ${domain}`}
            </Menu.Item>
          </Menu>
        )}
      </div>
      <div className="flex items-center gap-1" aria-hidden>
        {LEVEL_LADDER.map((l, i) => (
          <span
            key={l.level}
            className={cn(
              "h-1.5 flex-1 rounded-full",
              i < rank ? "bg-os-accent" : next?.level === l.level ? "bg-os-amber/60" : "bg-os-container",
            )}
          />
        ))}
      </div>
      <div className="flex justify-between gap-2 text-xs leading-4">
        {LEVEL_LADDER.map((l) =>
          next?.level === l.level ? (
            <span key={l.level} className="flex flex-col items-end gap-0.5">
              <span className="font-medium text-os-amber">{l.level} · requested</span>
              <button type="button" onClick={() => setViewing(true)} className={TEXT_ACTION}>
                View response
              </button>
            </span>
          ) : (
            <span
              key={l.level}
              className={l.level === eligibility.level ? "font-semibold text-foreground" : "text-os-grey"}
            >
              {l.level} {l.name}
            </span>
          ),
        )}
      </div>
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
            <span className="text-base font-semibold text-foreground">{memberName}</span>
            <span className="text-[13px] text-os-grey">{submitted}</span>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-os-item bg-os-well px-3.5 py-3 text-sm">
          <span className="text-os-grey">{from.level} {from.name}</span>
          <ArrowRight className="size-4 text-foreground" aria-hidden />
          <span className="font-semibold text-foreground">{to.level} {to.name}</span>
        </div>
        <dl className="flex flex-col">
          {request.answers.map((a, i) => (
            <div key={i} className="flex flex-col gap-1 border-b border-os-container py-3 last:border-b-0">
              <dt className="text-[13px] font-medium text-os-grey">{a.label}</dt>
              <dd className={cn("text-sm leading-[22px]", a.value ? "text-foreground" : "text-os-muted")}>
                {a.value || "No answer"}
              </dd>
            </div>
          ))}
        </dl>
        {canDecide && <div className="flex items-center gap-2">
          <Link to="/core/level-up" className={cn("mr-auto text-sm", TEXT_ACTION)}>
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
  onDone,
}: {
  domains: Array<{ id: string; displayName: string }>;
  allowedLevels: readonly Level[];
  onDone: () => void;
}) {
  const { fieldLabel, formClass } = useOsChrome();
  const fetcher = useFetcher();
  const [domainId, setDomainId] = useState("");
  const [level, setLevel] = useState<Level>("P1");
  const submitting = fetcher.state !== "idle";
  const wasSubmitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    formRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  useEffect(() => {
    if (submitting) {
      wasSubmitting.current = true;
    } else if (wasSubmitting.current) {
      wasSubmitting.current = false;
      onDone();
    }
  }, [submitting, onDone]);

  return (
    <fetcher.Form
      ref={formRef}
      method="post"
      className={cn("flex flex-col gap-3", formClass)}
      onKeyDown={(e) => {
        // An open Select's list is portaled out of the form; its Escape is its own.
        if (e.key === "Escape" && formRef.current?.contains(e.target as Node)) onDone();
      }}
    >
      <input type="hidden" name="intent" value="add-eligibility" />
      <div className="flex items-end gap-2">
        <label className={cn(fieldLabel, "min-w-0 flex-1")}>
          <span>Domain</span>
          <Select
            name="domainId"
            value={domainId}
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
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={submitting || !domainId}>
          Add
        </Button>
      </div>
    </fetcher.Form>
  );
}

// ─── Email list edit ─────────────────────────────────────────────────────────

// The school addresses are fixed; the member keeps one personal address.
export function EmailListEdit({
  daliEmail,
  dartmouthEmail,
  personalEmail,
}: {
  daliEmail: string | null;
  dartmouthEmail: string | null;
  personalEmail: string | null;
}) {
  // null hides the field, so the saved form clears the address.
  const [entry, setEntry] = useState<string | null>(personalEmail);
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
      {entry !== null ? (
        <div className="flex items-center gap-1.5">
          <input
            name="personalEmail"
            type="email"
            aria-label="Personal email"
            value={entry}
            onChange={(e) => setEntry(e.target.value)}
            className="w-full"
          />
          <button
            type="button"
            onClick={() => setEntry(null)}
            aria-label="Remove email"
            className="shrink-0 text-os-muted hover:text-destructive transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEntry("")}
          className="self-start inline-flex items-center gap-1 text-[12px] font-medium text-os-muted hover:text-foreground transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Add email
        </button>
      )}
    </div>
  );
}

// ─── Field plumbing ─────────────────────────────────────────────────────────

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

// Cities browsers still list under an old name, and the names people search for.
const ZONE_ALIASES: Record<string, string> = {
  "Asia/Calcutta": "Kolkata",
  "Asia/Kolkata": "Calcutta",
  "Europe/Kiev": "Kyiv",
  "Europe/Kyiv": "Kiev",
  "Asia/Saigon": "Ho Chi Minh City",
  "Asia/Rangoon": "Yangon",
  "Asia/Katmandu": "Kathmandu",
  "Asia/Shanghai": "Beijing",
};

function zoneAbbreviation(zone: string): string {
  try {
    return (
      new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? ""
    );
  } catch {
    return "";
  }
}

/** A zone labelled the way the ID card shows it, findable by its id, its
 *  abbreviation and the city's other name. */
export function timeZoneOption(zone: string) {
  return {
    value: zone,
    label: formatZoneLabel(zone),
    keywords: [zone, zone.replace(/[_/]/g, " "), zoneAbbreviation(zone), ZONE_ALIASES[zone]].filter(Boolean).join(" "),
  };
}

let zoneOptionCache: Array<ReturnType<typeof timeZoneOption>> | null = null;

export function TimeZoneField({
  name,
  defaultValue,
}: {
  name: string;
  defaultValue: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const options = useMemo(() => {
    zoneOptionCache ??= timeZoneOptions()
      .map(timeZoneOption)
      .sort((a, b) => a.label.localeCompare(b.label));
    const extra = defaultValue && !zoneOptionCache.some((o) => o.value === defaultValue) ? [timeZoneOption(defaultValue)] : [];
    return [{ value: "", label: "Not set" }, ...extra, ...zoneOptionCache];
  }, [defaultValue]);
  return (
    <>
      <input type="hidden" name={name} value={value} />
      <Combobox
        value={value}
        options={options}
        onChange={setValue}
        ariaLabel="Time zone"
        placeholder="Search for a time zone"
        emptyLabel="No time zones found"
        className="w-full"
      />
    </>
  );
}

function formatBirthday(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", {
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

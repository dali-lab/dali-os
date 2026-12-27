import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Link,
  useFetcher,
  useLocation,
  useRevalidator,
  useSearchParams,
} from "react-router";
import { Combobox, Menu, Select, Tooltip } from "~/components/ui/floating";
import {
  Activity,
  ArrowRight,
  ChevronDown,
  FileText,
  Heart,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Upload,
  User as ProfileTabIcon,
  Wallet,
} from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { PresenceProvider } from "~/components/collab/PresenceProvider";
import { PresenceBar } from "~/components/collab/PresenceBar";
import { PageTabRow } from "~/components/os-page";
import { useTabHref } from "~/hooks/useTabHref";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { formatDateShort } from "~/lib/display";
import { birthdayInputValue } from "~/lib/birthday";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { BasedInField } from "./BasedInField";
import { ProfileRequestCta } from "./ProfileRequestButtons";
import type { LevelUpRequest } from "~/members/lib/level-up-request.server";
import { ID_CARD_PRESSABLE, ProfileIdCard } from "./ProfileIdCard";
import { LINK_ROWS, MAIN_ROWS, MORE_ROWS, ROW, ROW_LABEL, RowIcon, type RowField } from "./profile-rows";
import { CARD_PRESSABLE, TEXT_ACTION, TOUCH_TARGET } from "./profile-styles";
import { ProfileMentorshipTab } from "./ProfileMentorship";
import { AchievementsBlock } from "./AchievementsBlock";
import { HistoryTimeline, StandingCard } from "./ProfileActivity";
import { AlumniDetailsCard } from "./AlumniDetailsCard";
import { PixelBoardLink } from "./PixelBoardLink";
import { PixelCharacter } from "./PixelCharacter";
import { PixelLinks } from "./PixelLinks";
import { CardHeader, NoneYet, PROFILE_CARD } from "./profile-card";
import { ReportCorrection, RolesSection } from "~/components/alumni-onboarding/RolesSection";
import { BirthdayField } from "~/components/ui/BirthdayField";
import { Notice } from "~/components/ui/Notice";
import { Radio } from "~/components/ui/Radio";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";
import { levelChangeBlock } from "~/projects/lib/level-rules";
import { useConfirmSubmit, useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Button } from "~/components/ui/Button";
import { iconButtonClass } from "~/components/ui/IconButton";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { ImportWorkHistoryModal } from "./ImportWorkHistoryModal";
import { WorkExperienceFields, type WorkExperienceFieldValues } from "./WorkExperienceFields";
import { modalCardClass } from "~/components/os-chrome";
import {
  formatMonthRange,
  workModeLabel,
  type WorkExperienceItem,
} from "~/members/lib/work-experience";
import type { Level } from "~/admin/lib/eligibility";
import { APPLICATION_TZ, formatZoneLabel, formatZoneShort } from "~/lib/timezone";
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

const TAB_ICONS = { profile: ProfileTabIcon, activity: Activity, mentorship: Heart } as const;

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
    hasAlumniView,
    rolesView,
    pendingReviews,
    isSelf,
    resume,
    requests,
    openTo,
    canEdit,
    canEditWork,
    canManageEligibility,
    allDomains,
    photoUrlResolved,
    collabToken,
    hasPixelBoard,
    pixelCharacter,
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
  const { tabHref } = useTabHref();

  // The project hub deep-links to a member's assignments (#project-assignments)
  // to change a level, and those now live under Activity. Done in an effect
  // rather than in the tab resolution above because the server never sees a
  // hash — reading it during render would mismatch on hydration.
  const location = useLocation();
  useEffect(() => {
    if (location.hash === "#project-assignments" && tab !== "activity") {
      setSearchParams(
        (prev) => {
          prev.set("tab", "activity");
          return prev;
        },
        { replace: true, preventScrollReset: true },
      );
    }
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
  const savingAbout = useFetcher({ key: ABOUT_FORM_ID }).state !== "idle";
  const editableAssignments = new Map(data.editableAssignments.map((a) => [a.id, a]));
  const openWarnings = data.warningCase?.warnings.filter((w) => w.status === "open").length ?? 0;

  const page = (
    <div className="os-profile flex flex-col gap-3">
      <PresenceBar className="self-end" />

      <div className="@container grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)] 2xl:grid-cols-[320px_minmax(0,1fr)] 2xl:gap-8">
      <ProfileIdCard
        member={member}
        photoUrlResolved={photoUrlResolved}
        canEdit={canEdit}
        isSelf={isSelf}
        isStaff={isStaff}
        isAlumni={hasAlumniView}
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
        editor={editingAbout && canEdit ? <AboutEditor member={member} onClose={() => setEditingAbout(false)} /> : undefined}
        sublineEditor={editingAbout && canEdit ? <SublineEditor member={member} /> : undefined}
        editorActions={
          <>
            <button
              type="button"
              onClick={() => setEditingAbout(false)}
              className={cn("rounded-os-item bg-os-id-chip/80 px-4 py-2.5 text-sm font-semibold text-os-id-chip-ink hover:bg-os-id-chip", ID_CARD_PRESSABLE)}
            >
              Cancel
            </button>
            <button
              type="submit"
              form={ABOUT_FORM_ID}
              disabled={savingAbout}
              className={cn("rounded-os-item bg-os-id-ink px-5 py-2.5 text-sm font-semibold text-os-id-card hover:opacity-90 disabled:opacity-70", ID_CARD_PRESSABLE)}
            >
              Save
            </button>
          </>
        }
        more={moreAboutRows(member)}
        pixelSelf={
          pixelCharacter ? (
            <div className="flex flex-wrap items-center gap-3">
              <PixelCharacter config={pixelCharacter} name={member.firstName} />
              {isSelf && <PixelLinks />}
            </div>
          ) : undefined
        }
        cta={
          isSelf ? undefined : (
            <div className="flex flex-col gap-2 empty:hidden">
              <ProfileRequestCta openTo={openTo} firstName={member.firstName} requests={requests} />
              <PixelBoardLink
                memberId={member.id}
                hasPixelBoard={hasPixelBoard}
                isSelf={isSelf}
                className={cn(
                  "flex w-full items-center justify-center rounded-os-item bg-os-id-chip/80 px-4 py-2.5 text-sm font-semibold text-os-id-chip-ink hover:bg-os-id-chip",
                  ID_CARD_PRESSABLE,
                )}
              />
            </div>
          )
        }
      />

      <div className="flex min-w-0 flex-col lg:h-[calc(100dvh-9.5rem)] lg:min-h-[480px]">
      <div className="shrink-0">
      <PageTabRow
        label="Profile sections"
        tabs={TABS.filter((t) => t !== "mentorship" || mentorship).map((t) => ({
          label: TAB_LABELS[t],
          icon: TAB_ICONS[t],
          count: t === "activity" && openWarnings > 0 ? openWarnings : undefined,
          active: tab === t,
          href: tabHref(t),
        }))}
      />
      </div>

      {actionError && (
        <Notice tone="danger" className="mt-3">
          {actionError}
        </Notice>
      )}

      {/* One well for every tab, with a floor under it so a short tab doesn't
          collapse the page under your scroll offset — same as the project
          page's tab body. */}
      <div
        role="region"
        id="profile-tabpanel"
        aria-label={TAB_LABELS[tab]}
        className="flex min-h-[25vh] flex-col gap-4 pt-4 no-scrollbar os-scroll-fade overscroll-none lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
      >
        {tab === "profile" && (
          <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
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
              {hasAlumniView && <AlumniDetailsCard member={member} openTo={openTo} canEdit={canEdit} />}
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

            {rolesView && (
              <section id="alumni-roles" className={PROFILE_CARD}>
                <CardHeader title="Roles at DALI" />
                <div className="flex flex-col gap-3 px-5 pb-5 pt-2">
                  <RolesSection roles={rolesView} />
                  <ReportCorrection />
                </div>
              </section>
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
    ["majors", member.majors.join(", ")],
    ["minors", member.minors.join(", ")],
    ["classYear", member.classYear?.toString() ?? ""],
    ["hometown", member.hometown ?? ""],
    ["currentLocation", member.currentLocation ?? ""],
    ["birthday", birthdayInputValue(member.birthday)],
    ["dietaryRestrictions", member.dietaryRestrictions ?? ""],
    ["phoneNumber", member.phoneNumber ?? ""],
    ["personalEmail", member.personalEmail ?? ""],
    ["preferredEmail", member.preferredEmail ?? ""],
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
  "majors",
  "minors",
  "classYear",
  "hometown",
  "currentLocation",
  "birthday",
  "dietaryRestrictions",
]);

/** One line of the inline editor. It is the card's own line (same icon, same 36px row, same
 *  gap) with the text turned into a field; the label is spoken and the field carries it as
 *  its placeholder. The field is pulled left by its own padding so typed text sits exactly
 *  where the read-only text did. */
function InlineEditRow({ field, htmlFor, children }: { field: RowField; htmlFor?: string; children: ReactNode }) {
  return (
    <div className={cn(ROW, "items-start")}>
      <span className="flex h-9 items-center">
        <RowIcon field={field} />
      </span>
      <div className="-ml-2 min-w-0 flex-1">
        <label htmlFor={htmlFor} className="sr-only">
          {ROW_LABEL[field]}
        </label>
        {children}
      </div>
    </div>
  );
}

/** Edit profile, in place: the blue card's own lines turn into fields. */
export const ABOUT_FORM_ID = "profile-about-form";

/** Pronouns and handle, in the line under the name where they read. */
export function SublineEditor({ member }: { member: ProfileMember }) {
  const { formClass } = useOsChrome();
  const fid = useId();
  return (
    <div className={cn(formClass, "os-profile-form flex flex-col gap-1")}>
      <label htmlFor={`${fid}-pronouns`} className="sr-only">
        Pronouns
      </label>
      <TextInput
        id={`${fid}-pronouns`}
        form={ABOUT_FORM_ID}
        name="pronouns"
        defaultValue={member.pronouns ?? ""}
        placeholder="Pronouns"
        className="w-full min-w-0"
      />
      <label htmlFor={`${fid}-handle`} className="sr-only">
        Handle
      </label>
      <div className="relative">
        <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-os-id-sub">
          @
        </span>
        <TextInput
          id={`${fid}-handle`}
          form={ABOUT_FORM_ID}
          name="handle"
          defaultValue={member.handle ?? ""}
          placeholder="handle"
          // Clears the "@" that sits inside the well.
          style={{ paddingLeft: "1.75rem" }}
          className="w-full min-w-0"
        />
      </div>
    </div>
  );
}

export function AboutEditor({ member, onClose }: { member: ProfileMember; onClose: () => void }) {
  const { formClass } = useOsChrome();
  const fid = useId();
  const fetcher = useFetcher<{ error?: string } | null>({ key: ABOUT_FORM_ID });
  // Closes once the server takes it, so a refused save keeps what was typed.
  const submitted = useRef(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (fetcher.state !== "idle") {
      submitted.current = true;
    } else if (submitted.current) {
      submitted.current = false;
      if (fetcher.data?.error) setError(fetcher.data.error);
      else onClose();
    }
  }, [fetcher.state, fetcher.data, onClose]);

  const text = (name: string, label: string, value: string | null | undefined, extra?: { type?: string; inputMode?: "tel" }) => (
    <TextInput
      id={`${fid}-${name}`}
      name={name}
      type={extra?.type ?? "text"}
      inputMode={extra?.inputMode}
      defaultValue={value ?? ""}
      placeholder={label}
      className="w-full"
    />
  );

  // Every field, keyed by the row it replaces. The order comes from MAIN_ROWS /
  // MORE_ROWS / LINK_ROWS, the same lists the read-only card walks.
  const fields: Record<RowField, ReactNode> = {
    majors: text("majors", "Majors, separated by commas", member.majors.join(", ")),
    minors: text("minors", "Minors, separated by commas", member.minors.join(", ")),
    classYear: text("classYear", "Class year", member.classYear?.toString(), { type: "number" }),
    currentLocation: <BasedInField value={member} />,
    timeZone: <TimeZoneField name="timeZone" defaultValue={member.timeZone ?? ""} />,
    email: (
      <EmailListEdit
        daliEmail={member.daliEmail}
        dartmouthEmail={member.dartmouthEmail}
        personalEmail={member.personalEmail}
        preferredEmail={member.preferredEmail}
      />
    ),
    netId: text("netId", "NetID", member.netId),
    hometown: text("hometown", "Hometown", member.hometown),
    birthday: <BirthdayField name="birthday" defaultValue={birthdayInputValue(member.birthday)} className="w-full" />,
    dietaryRestrictions: (
      <TextArea
        id={`${fid}-dietaryRestrictions`}
        name="dietaryRestrictions"
        rows={1}
        autosize
        defaultValue={member.dietaryRestrictions ?? ""}
        placeholder="Dietary restrictions"
        className="w-full"
      />
    ),
    githubUsername: text("githubUsername", "GitHub username", member.githubUsername),
    linkedinUrl: text("linkedinUrl", "LinkedIn URL", member.linkedinUrl, { type: "url" }),
    personalSite: text("personalSite", "Personal site", member.personalSite, { type: "url" }),
    phoneNumber: text("phoneNumber", "Phone", member.phoneNumber, { inputMode: "tel" }),
  };
  const row = (field: RowField) => (
    <InlineEditRow key={field} field={field} htmlFor={`${fid}-${field}`}>
      {fields[field]}
    </InlineEditRow>
  );

  return (
    <fetcher.Form method="post" preventScrollReset id={ABOUT_FORM_ID} onSubmit={() => setError(null)} className="flex shrink-0 flex-col gap-4">
      {error && <Notice tone="danger">{error}</Notice>}
      <input type="hidden" name="intent" value="profile" />
      <PersonalHiddenFields member={member} exclude={EDITOR_FIELDS} />
      <div data-testid="edit-profile-fields" className={cn(formClass, "os-profile-form flex flex-col gap-4")}>
        <div className="flex flex-col gap-3">{MAIN_ROWS.map(row)}</div>
        <div className="flex flex-col gap-2.5">
          {/* Where the card's "Show more" sits; here it is simply open. */}
          <p className="flex items-center gap-1 self-start text-sm font-medium text-os-id-ink">
            More about you
            <ChevronDown aria-hidden className="size-4 rotate-180" />
          </p>
          <div className="flex flex-col gap-3">{MORE_ROWS.map(row)}</div>
        </div>
        <div className="flex flex-col gap-3">{LINK_ROWS.map(row)}</div>
      </div>
    </fetcher.Form>
  );
}

const CONTACT_FIELDS = new Set([
  "phoneNumber",
  "personalEmail",
  "preferredEmail",
  "githubUsername",
  "linkedinUrl",
  "personalSite",
  "timeZone",
]);

const EDITOR_FIELDS = new Set([...ABOUT_FIELDS, ...CONTACT_FIELDS]);

// ─── More about and roles ───────────────────────────────────────────────────

export function moreAboutRows(member: ProfileMember) {
  return [
    { field: "minors", label: "Minors", value: member.minors.join(", ") },
    { field: "netId", label: "NetID", value: member.netId },
    { field: "hometown", label: "Hometown", value: member.hometown },
    { field: "birthday", label: "Birthday", value: formatBirthday(member.birthday) },
    { field: "dietaryRestrictions", label: "Dietary", value: member.dietaryRestrictions },
  ].filter((r) => Boolean(r.value));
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
    <article className={cn(PROFILE_CARD, "flex-1")}>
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
        {roleLabels.length === 0 && eligibilities.length === 0 && !adding && <NoneYet />}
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
    <article className={cn("@container h-full", PROFILE_CARD)}>
      <CardHeader
        title="Work experience"
        trailing={
          canEdit && (
            <div className="flex items-center gap-1.5">
              {isSelf && (
                <button type="button" onClick={() => setImporting(true)} className={CARD_PILL_CLASS}>
                  <Upload className="size-icon-sm" />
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
      {resume && (
        <ResumeLine memberId={memberId} resume={resume} isSelf={isSelf} />
      )}
      {experiences.length === 0 && !resume && (
        <div className="px-5 pb-5">
          <NoneYet />
        </div>
      )}
      <ul className="flex flex-col px-5 pb-5 empty:hidden">
        {experiences.map((w) => {
          const place = [w.location, workModeLabel(w.workMode)].filter(Boolean).join(" · ");
          return (
            <li key={w.id} className="flex flex-col gap-2 border-b border-os-container py-4 first:pt-1 last:border-0 last:pb-0">
              <div className="flex items-start gap-3">
                {/* Role and dates share the first line, company and place the second. */}
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
                  <div className="flex flex-col @xs:flex-row @xs:items-baseline @xs:justify-between @xs:gap-4">
                    <p className="min-w-0 text-sm font-medium text-foreground">{w.position}</p>
                    <p className="shrink-0 text-sm text-os-grey tabular-nums">{formatMonthRange(w.startMonth, w.endMonth)}</p>
                  </div>
                  <div className="flex flex-col text-sm text-os-grey @xs:flex-row @xs:items-baseline @xs:justify-between @xs:gap-4">
                    <p className="min-w-0">{w.company}</p>
                    {place && <p className="@xs:max-w-[55%] @xs:text-right">{place}</p>}
                  </div>
                </div>
                {canEdit && (
                  <Menu
                    align="right"
                    ariaLabel={`${w.position} actions`}
                    trigger={
                      <button type="button" aria-label={`Change ${w.position}`} className={iconButtonClass("sm", cn(ICON_TAP_AREA, "-my-1"))}>
                        <MoreHorizontal className="size-4" aria-hidden />
                      </button>
                    }
                  >
                    <Menu.Item onSelect={() => setEditing(w)}>Edit</Menu.Item>
                    <Menu.Item destructive onSelect={() => void onDelete(w)}>
                      Remove
                    </Menu.Item>
                  </Menu>
                )}
              </div>
              {w.description && (
                <p className="whitespace-pre-line text-sm text-foreground wrap-anywhere">{w.description}</p>
              )}
            </li>
          );
        })}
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
  const timeZone = useUserTimeZone();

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
        <span>Uploaded {formatDateShort(resume.uploadedAt, timeZone)}</span>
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
      containerClassName={modalCardClass("medium")}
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
          <Notice tone="danger">{fetcher.data.error}</Notice>
        )}

        <WorkExperienceFields
          value={values}
          onChange={(patch) => setValues((v) => ({ ...v, ...patch }))}
        />

        <ModalFooter onCancel={onClose} cancelDisabled={busy}>
          <Button type="submit" pending={busy}>
            Save
          </Button>
        </ModalFooter>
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

function ProfileLevelEditor({
  assignment,
}: {
  assignment: ProfileProjectAssignment;
}) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const value =
    (fetcher.formData?.get("level") as string | null) ?? assignment.level;
  const busy = fetcher.state !== "idle";
  const error = fetcher.data?.error;

  function disabledReason(opt: "P1" | "P2" | "P3"): string | null {
    const block = levelChangeBlock({
      from: assignment.level as Level,
      to: opt,
      ceiling: assignment.eligibilityLevel as Level | null,
      activeMenteeCount: assignment.activeMenteeCount,
    });
    if (block === "ceiling") {
      return assignment.eligibilityLevel
        ? `Eligible only up to ${assignment.eligibilityLevel} in ${assignment.domain.name}. Promote first.`
        : `No ${assignment.domain.name} eligibility. Promote first.`;
    }
    if (block === "mentees") {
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
        <span className="text-xs leading-tight text-destructive" role="alert">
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
              <button type="button" aria-label={`Change ${domain} role`} disabled={busy} className={iconButtonClass("sm", ICON_TAP_AREA)}>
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
    <Modal open onClose={onClose} labelledBy="level-up-title" containerClassName={modalCardClass("medium")}>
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

// The school addresses are fixed; the member keeps one personal address and
// marks which address is primary.
export function EmailListEdit({
  daliEmail,
  dartmouthEmail,
  personalEmail,
  preferredEmail,
}: {
  daliEmail: string | null;
  dartmouthEmail: string | null;
  personalEmail: string | null;
  preferredEmail: string | null;
}) {
  const locked = [daliEmail, dartmouthEmail].filter(Boolean) as string[];
  const [personal, setPersonal] = useState(personalEmail ?? "");
  // The pick is a row, not an address, so it follows the personal email as it is typed.
  const [primary, setPrimary] = useState<number | "personal" | null>(() => {
    const wanted = preferredEmail?.toLowerCase();
    if (!wanted) return null;
    const i = locked.findIndex((e) => e.toLowerCase() === wanted);
    if (i >= 0) return i;
    return personalEmail?.toLowerCase() === wanted ? "personal" : null;
  });
  const primaryValue = primary === "personal" ? personal : primary === null ? "" : locked[primary];
  const primaryRadio = (key: number | "personal", email: string) => (
    <Tooltip content="Primary email">
      <Radio
        aria-label={`Make ${email || "personal email"} primary`}
        checked={primary === key}
        onChange={() => setPrimary(key)}
        className="shrink-0"
      />
    </Tooltip>
  );

  return (
    <div className="flex flex-col gap-3">
      <input type="hidden" name="preferredEmail" value={primaryValue} />
      {locked.map((email, i) => (
        <div key={email} className="flex min-h-9 items-center gap-2 pl-2 text-sm leading-[18px] text-os-id-ink/70">
          <span className="truncate">{email}</span>
          <span className="ml-auto flex shrink-0 items-center gap-2">
            <Lock aria-label="Verified, can't be changed" role="img" className="size-3.5 opacity-70" />
            {primaryRadio(i, email)}
          </span>
        </div>
      ))}
      {/* One personal email: edit it, or empty it to remove it. */}
      <div className="flex items-center gap-2">
        <TextInput
          name="personalEmail"
          type="email"
          aria-label="Personal email"
          placeholder="Personal email"
          value={personal}
          onChange={(e) => setPersonal(e.target.value)}
          className="w-full min-w-0 flex-1"
        />
        {primaryRadio("personal", personal)}
      </div>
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
        displayValue={value ? formatZoneShort(value) : undefined}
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

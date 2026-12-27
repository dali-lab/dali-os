import { useTabHref } from "~/hooks/useTabHref";
import { partnerRecordHandle } from "~/partners/components/PartnerCrmNav";
import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { useState } from "react";
import {
  Form,
  Link,
  redirect,
  replace,
  useActionData,
  useLoaderData,
  useNavigate,
  useRevalidator,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { FolderKanban, Pencil } from "lucide-react";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { PageTabRow } from "~/components/os-page";
import { useSearchParamChoice } from "~/hooks/useSearchParamState";
import { IconButton } from "~/components/ui/IconButton";
import { useDeleteApplicationRow } from "../components/application/useDeleteApplicationRow";
import { PageBarMenuItems, PageBarTitle } from "~/components/shell/page-bar-slot";
import { useToast } from "~/components/ui/toast";
import { Pill } from "~/components/ui/Pill";
import { buttonClasses } from "~/components/ui/Button";
import type { Route } from "./+types/core.partners.applications.$id";
import { prisma } from "~/lib/db.server";
import { runPartnerApplicationIntent } from "../lib/partner-application-intent.server";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getCollabToken } from "~/lib/collab-token.server";
import { isCore } from "~/lib/roles";
import { coreHandle } from "~/core/coreNav";
import { PARTNER_STAGE_LABELS as STAGE_LABEL } from "../lib/partner-application";
import { AnswerValue } from "~/forms/components/AnswerValue";
import { formAnswerRows } from "~/forms/lib/answer-rows.server";
import type { Question } from "~/types";
import { DocEditor } from "~/components/doc";
import { isEmptyBlocks } from "~/lib/blocks";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { getPartnerContactEmailThreads } from "../lib/partner-email.server";
import {
  partnerContractStatus,
  listPartnerContractDocuments,
} from "../lib/partner-contract.server";
import { PropertyRail } from "../components/application/PropertyRail";
import { ProjectIcon } from "~/components/ProjectIcon";
import { postPartnerApplicationIntent } from "../lib/partner-detail-fetch";
import { ProjectIconPicker } from "~/projects/components/ProjectIconPicker";
import { listActiveCoreMembers, resolveApplicationIcon } from "~/lib/core-members.server";
import { STAGE_TONE } from "../lib/partner-home";
import { DetailsLayout, RailGroup } from "../components/application/rail";
import { SummarySection } from "../components/application/SummarySection";
import { APPLICATION_TABS, RECORD_TABS, type RecordTab } from "../lib/record-tab";
import { EvaluationTab } from "../components/application/EvaluationTab";
import { ActivityTab } from "../components/application/ActivityTab";
import { EmailTab } from "../components/application/EmailTab";
import { MeetingsTab } from "../components/application/MeetingsTab";
import { splitStageControls, useStageActions } from "../components/application/StageActions";
import { SowTab } from "../components/application/SowTab";
import { ScheduleInterviewModal } from "../components/ScheduleInterviewModal";
import { TextArea } from "~/components/ui/TextArea";
import { TextInput } from "~/components/ui/TextInput";

export const meta: Route.MetaFunction = ({ data }) => {
  const a = (data as { application?: { title: string } } | undefined)
    ?.application;
  return [
    {
      title: a
        ? `${a.title} · Partner applications · DALI OS`
        : "Partner Application · DALI OS",
    },
  ];
};

// The trailing crumb reads the application title off `trailLabel`, set below,
// so the trail is "Core › Partner CRM › <application title>".
export const handle = {
  ...partnerRecordHandle("/core/partners", (data) => (data as { trailLabel?: string } | null)?.trailLabel),
  favoriteRoute: true,
};

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, []);
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const application = await prisma.partnerApplication.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      title: true,
      iconEmoji: true,
      piUserId: true,
      summary: true,
      stage: true,
      sowDocId: true,
      sowState: true,
      resultingProjectId: true,
      continuesProject: { select: { id: true, name: true } },
      source: true,
      evalRubric: true,
      interviewRating: true,
      ambiguityRating: true,
      nextStep: true,
      nextStepDueAt: true,
      holdUntil: true,
      fundingType: true,
      feeCents: true,
      legalEntityName: true,
      legalEntityAddress: true,
      paymentSchedule: true,
      contractBindingId: true,
      decisionReason: true,
      rejectReason: true,
      partnerOrg: { select: { id: true, name: true, logoUrl: true } },
      applicantContact: { select: { id: true, name: true, email: true } },
      targetTerms: {
        orderBy: { term: { sortKey: "asc" } },
        select: { termId: true, term: { select: { code: true } } },
      },
      domains: {
        orderBy: { domain: { displayName: "asc" } },
        select: {
          id: true,
          domainId: true,
          expectedChallenges: true,
          expectedMembers: true,
          domain: { select: { displayName: true } },
        },
      },
      formSubmission: {
        select: {
          answers: true,
          formVersion: { select: { questions: true } },
        },
      },
      meetings: {
        orderBy: { scheduledAt: "desc" },
        select: {
          id: true,
          scheduledAt: true,
          attendeeUserIds: true,
          notes: true,
          debrief: true,
          outcome: true,
          scheduledMeeting: { select: { id: true, selectedAt: true, meetingUrl: true } },
        },
      },
      meetingRequests: {
        where: { status: { in: ["Pending", "Declined"] } },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          startTime: true,
          durationMinutes: true,
          note: true,
          status: true,
          responseNote: true,
          createdAt: true,
        },
      },
    },
  });
  if (!application) throw new Response("Not found", { status: 404 });

  // The partner's answers to the bound application form (if one was bound
  // when they applied), resolved to label/value pairs for display.
  const formAnswers = application.formSubmission
    ? await formAnswerRows(
        (application.formSubmission.formVersion.questions as unknown as Question[]) ?? [],
        (application.formSubmission.answers as Record<string, unknown>) ?? {},
      )
    : [];

  const [allDomains, terms, canEdit] = await Promise.all([
    prisma.domain.findMany({
      where: { active: true },
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true },
    }),
    prisma.term.findMany({
      orderBy: { sortKey: "desc" },
      select: { id: true, code: true },
    }),
    isCore(auth.user.sub),
  ]);

  // Domains not yet on this application — offered in the "add scope" picker.
  const usedDomainIds = new Set(application.domains.map((d) => d.domainId));
  const availableDomains = allDomains.filter((d) => !usedDomainIds.has(d.id));

  const collabToken = await getCollabToken(request);
  const userName =
    [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") ||
    auth.user.email;

  // Core member list for the meeter / attendee pickers.
  const coreMembers = await listActiveCoreMembers(request);
  const iconEmoji = await resolveApplicationIcon(application);

  // Activity timeline (newest first) + a name map for the acting Core members.
  let activities: {
    id: string;
    createdAt: string;
    applicationId: string | null;
    actorUserId: string | null;
    type: string;
    body: string | null;
    metadata: Record<string, unknown> | null;
  }[] = [];
  let actorNames: Record<string, string> = {};
  const rows = await prisma.partnerActivity.findMany({
    where: { applicationId: params.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      applicationId: true,
      actorUserId: true,
      type: true,
      body: true,
      metadata: true,
    },
  });
  activities = rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    applicationId: r.applicationId,
    actorUserId: r.actorUserId,
    type: r.type,
    body: r.body,
    metadata: (r.metadata ?? null) as Record<string, unknown> | null,
  }));
  const actorIds = [
    ...new Set(rows.map((r) => r.actorUserId).filter(Boolean)),
  ] as string[];
  if (actorIds.length > 0) {
    const users = await prisma.user.findMany({
      where: { id: { in: actorIds } },
      select: { id: true, firstName: true, lastName: true, daliEmail: true },
    });
    actorNames = Object.fromEntries(
      users.map((u) => [
        u.id,
        [u.firstName, u.lastName].filter(Boolean).join(" ") ||
          u.daliEmail ||
          u.id,
      ]),
    );
  }

  const emailThreads = await getPartnerContactEmailThreads(application.applicantContact.id);
  const contract = await partnerContractStatus(application.id);
  const contractDocuments = canEdit ? await listPartnerContractDocuments() : [];

  return {
    application: {
      id: application.id,
      title: application.title,
      iconEmoji,
      piUserId: application.piUserId,
      summary: application.summary,
      stage: application.stage,
      sowDocId: application.sowDocId,
      sowState: application.sowState,
      resultingProjectId: application.resultingProjectId,
      continuesProject: application.continuesProject,
      targetTerms: application.targetTerms.map((t) => ({
        termId: t.termId,
        code: t.term.code,
      })),
      partner: application.partnerOrg,
      applicant: application.applicantContact,
      source: application.source,
      evalRubric: application.evalRubric,
      interviewRating: application.interviewRating,
      ambiguityRating: application.ambiguityRating,
      nextStep: application.nextStep,
      nextStepDueAt: application.nextStepDueAt?.toISOString() ?? null,
      holdUntil: application.holdUntil?.toISOString() ?? null,
      fundingType: application.fundingType,
      feeCents: application.feeCents,
      legalEntityName: application.legalEntityName,
      legalEntityAddress: application.legalEntityAddress,
      paymentSchedule: application.paymentSchedule,
      contractBindingId: application.contractBindingId,
      decisionReason: application.decisionReason,
      rejectReason: application.rejectReason,
      domains: application.domains.map((d) => ({
        id: d.id,
        domainId: d.domainId,
        domainName: d.domain.displayName,
        // Legacy ProseMirror scope docs convert to block JSON on read; edits
        // save blocks back to the same column.
        expectedChallenges: ensureBlocks(d.expectedChallenges),
        expectedMembers: d.expectedMembers,
      })),
      meetings: application.meetings.map((m) => ({
        id: m.id,
        scheduledAt: m.scheduledAt.toISOString(),
        attendeeUserIds: m.attendeeUserIds,
        notes: m.notes,
        debrief: m.debrief,
        outcome: m.outcome,
        scheduledMeeting: m.scheduledMeeting
          ? {
              id: m.scheduledMeeting.id,
              startTime: m.scheduledMeeting.selectedAt?.toISOString() ?? null,
              meetingUrl: m.scheduledMeeting.meetingUrl,
            }
          : null,
      })),
      meetingRequests: application.meetingRequests.map((r) => ({
        id: r.id,
        startTime: r.startTime.toISOString(),
        durationMinutes: r.durationMinutes,
        note: r.note,
        status: r.status,
        responseNote: r.responseNote,
        createdAt: r.createdAt.toISOString(),
      })),
    },
    formAnswers,
    availableDomains,
    terms,
    canEdit,
    collabToken,
    userName,
    coreMembers,
    activities,
    actorNames,
    emailThreads,
    contract,
    contractDocuments,
    trailLabel: application.title,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await isCore(auth.user.sub))) {
    return { error: "You don't have permission to edit this application." };
  }

  const result = await runPartnerApplicationIntent(await request.formData(), {
    applicationId: params.id,
    actorUserId: auth.user.sub,
    request,
  });
  if ("error" in result) return result;
  if (result.redirectTo) return redirect(result.redirectTo);
  return replace(`/core/partners/applications/${params.id}${new URL(request.url).search}`);
}

// loader returns redirect() (a Response) on auth-fail branches; the component
// only renders on the data branch, so narrow it out.
type LoaderData = Exclude<Awaited<ReturnType<typeof loader>>, Response>;

export default function PartnerApplicationDetail() {
  const { application } = useLoaderData<typeof loader>();
  return <ApplicationRecord key={application.id} />;
}

function ApplicationRecord() {
  const {
    application,
    formAnswers,
    availableDomains,
    terms,
    canEdit: canEditPerm,
    collabToken,
    userName,
    coreMembers,
    activities,
    actorNames,
    emailThreads,
    contract,
    contractDocuments,
  } = useLoaderData<typeof loader>();
  // Always-inline editing (gated only by permission), matching the rest of the
  // site — no view/edit mode toggle.
  const canEdit = canEditPerm;
  const actionData = useActionData<typeof action>();
  const revalidator = useRevalidator();
  const refresh = () => revalidator.revalidate();
  const { tabHref } = useTabHref();
  const [tab] = useSearchParamChoice<RecordTab>("tab", RECORD_TABS, "overview");
  const [showScheduler, setShowScheduler] = useState(false);

  const topBar = actionData?.error ? (
    <Notice tone="danger">
      {actionData.error}
    </Notice>
  ) : null;

  const header = <Header application={application} canEdit={canEdit} />;
  const details = (
    <SummarySection application={application} canEdit={canEdit} />
  );
  const stageActions = useStageActions({
    application,
    canEdit,
    onOpenSchedule: () => setShowScheduler(true),
    onChanged: refresh,
  });
  const stageControls = splitStageControls(stageActions.controls);
  const evaluation = canEdit ? (
    <EvaluationTab
      applicationId={application.id}
      evalRubric={application.evalRubric}
      interviewRating={application.interviewRating}
      canEdit={canEdit}
      onChanged={refresh}
    />
  ) : null;
  const meetings = canEdit ? (
    <MeetingsTab
      applicationId={application.id}
      meetings={application.meetings}
      meetingRequests={application.meetingRequests}
      coreMembers={coreMembers}
      canEdit={canEdit}
      onScheduleMeeting={() => setShowScheduler(true)}
      onChanged={refresh}
    />
  ) : null;
  const answers =
    formAnswers.length > 0 ? (
      <RailGroup title="Answers">
        <div className="flex flex-col gap-3">
          {formAnswers.map((row) => (
            <div key={row.key}>
              <p className="mb-0.5 text-sm text-muted-foreground">{row.label}</p>
              <p className="whitespace-pre-wrap text-sm text-foreground"><AnswerValue value={row.value} files={row.files} kind={row.kind} /></p>
            </div>
          ))}
        </div>
      </RailGroup>
    ) : null;
  const domainScope = <DomainScopeBlock domains={application.domains} canEdit={canEdit} />;
  const sow = (
    <SowTab
      applicationId={application.id}
      sowState={application.sowState}
      canEdit={canEdit}
      collabToken={collabToken}
      userName={userName}
      onChanged={refresh}
    />
  );

  // Tabbed record (CRM convention): a top band holds identity + the stage
  // stepper + advance/triage actions (always visible), and the body is tabbed
  // so each heavy section gets full width. Overview (activity feed + key
  // details) is the default, front-and-center, like every CRM record page.
  const activityFeed = (
    <ActivityTab
      card
      applicationId={application.id}
      activities={activities}
      actorNames={actorNames}
      emailThreads={emailThreads}
      canEdit={canEdit}
      onChanged={refresh}
    />
  );

  const propertyRail = (
    <PropertyRail
      application={{
        id: application.id,
        stage: application.stage,
        applicant: application.applicant,
        partner: application.partner,
        resultingProjectId: application.resultingProjectId,
        piUserId: application.piUserId,
        source: application.source,
        nextStep: application.nextStep,
        nextStepDueAt: application.nextStepDueAt,
        holdUntil: application.holdUntil,
        // This loader keys target terms {termId, code}; the rail keys them {id, code}.
        targetTerms: application.targetTerms.map((t) => ({ id: t.termId, code: t.code })),
        summary: application.summary,
        domains: application.domains,
        fundingType: application.fundingType,
        feeCents: application.feeCents,
        legalEntityName: application.legalEntityName,
        legalEntityAddress: application.legalEntityAddress,
        paymentSchedule: application.paymentSchedule,
        sowState: application.sowState,
        contractBindingId: application.contractBindingId,
      }}
      canEdit={canEdit}
      domainOptions={availableDomains.map((d) => ({ id: d.id, name: d.displayName }))}
      termOptions={terms.map((t) => ({ id: t.id, code: t.code }))}
      contract={contract}
      contractDocuments={contractDocuments}
      coreMembers={coreMembers}
      onChanged={refresh}
    />
  );

  const emailTab = (
    <EmailTab contactId={application.applicant?.id ?? ""} threads={emailThreads} />
  );

  return (
    <>
    <div className="flex flex-col gap-6">
      {topBar}

      {header}
      <PageBarMenuItems items={stageControls.menu} />

      <PageTabRow
        label="Record sections"
        controls={stageControls.row}
        tabs={APPLICATION_TABS.map((t) => ({
          label: t.label,
          icon: t.icon,
          active: tab === t.key,
          href: tabHref(t.key === "overview" ? null : t.key),
        }))}
      />

      {stageActions.panel}

      {tab === "overview" && activityFeed}
      {tab === "evaluation" &&
        (evaluation ?? (
          <p className="text-sm text-muted-foreground">
            You don't have permission to evaluate this application.
          </p>
        ))}
      {tab === "meetings" &&
        (meetings ?? (
          <p className="text-sm text-muted-foreground">
            You don't have permission to log meetings.
          </p>
        ))}
      {tab === "details" && (
        <div className="rounded-os-card bg-card p-5 border border-border">
          <DetailsLayout>
            {propertyRail}
            {details}
            {domainScope}
            {answers}
          </DetailsLayout>
        </div>
      )}
      {tab === "sow" && sow}
      {tab === "email" && emailTab}
    </div>
    {showScheduler && (
      <ScheduleInterviewModal
        applicationId={application.id}
        partnerName={application.applicant.name}
        partnerEmail={application.applicant.email}
        onClose={() => setShowScheduler(false)}
        onScheduled={() => {
          setShowScheduler(false);
          refresh();
        }}
      />
    )}
    </>
  );
}


// ─── Existing components (unchanged below) ────────────────────────────────────

function Header({
  application,
  canEdit,
}: {
  application: LoaderData["application"];
  canEdit: boolean;
}) {
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const toast = useToast();
  const deleteRow = useDeleteApplicationRow({
    application,
    canEdit,
    onDeleted: () => navigate("/core/partners"),
  });

  async function save(intent: "title" | "icon", fields: Record<string, string | null>) {
    const result = await postPartnerApplicationIntent(application.id, intent, fields);
    if (!result.ok) toast.error(result.error ?? "Couldn't save that.");
    await revalidator.revalidate();
  }

  return (
    <header className="flex min-w-0 flex-col gap-3">
      <PageBarTitle title={application.title} onRename={canEdit ? (title) => save("title", { title }) : undefined} />
      <PageBarMenuItems
        items={[
          application.resultingProjectId && {
            group: "overflow",
            key: "project",
            label: "Open project",
            icon: FolderKanban,
            to: `/projects/${application.resultingProjectId}`,
          },
          deleteRow,
        ]}
      />
      <div className="flex items-center gap-2 flex-wrap">
        {canEdit ? (
          <ProjectIconPicker
            iconEmoji={application.iconEmoji}
            editing
            onChange={(iconEmoji) => void save("icon", { iconEmoji })}
          />
        ) : (
          application.iconEmoji && <ProjectIcon iconEmoji={application.iconEmoji} size="lg" />
        )}
        <PageTitle>{application.title}</PageTitle>
        <Pill dot={STAGE_TONE[application.stage]} className="ml-1">{STAGE_LABEL[application.stage]}</Pill>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span className="min-w-0">
          {application.applicant?.name ?? "Unknown applicant"}
          {application.partner && (
            <>
              {" · "}
              <Link to={`/core/partners/orgs/${application.partner.id}`} className="text-os-accent-ink hover:underline">
                {application.partner.name}
              </Link>
            </>
          )}
        </span>
      </div>
    </header>
  );
}

// Team size, adding and removing domains live in the property rail; this block
// only holds what the rail has no room for, the scope text per domain.
function DomainScopeBlock({
  domains,
  canEdit,
}: {
  domains: LoaderData["application"]["domains"];
  canEdit: boolean;
}) {
  const revalidator = useRevalidator();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);

  async function save(d: LoaderData["application"]["domains"][number], challenges: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/partner-application-domains/${d.id}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedMembers: d.expectedMembers, expectedChallenges: challenges }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(b.error ?? `Request failed: ${res.status}`);
      }
      setEditId(null);
      revalidator.revalidate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  if (domains.length === 0) return null;

  return (
    <RailGroup title="Domain scope">
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-col divide-y divide-border">
        {domains.map((d) =>
          editId === d.id ? (
            <DomainScopeEditRow key={d.id} row={d} busy={busy} onCancel={() => setEditId(null)} onSave={(c) => void save(d, c)} />
          ) : (
            <div key={d.id} className="flex items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <span className="text-sm font-medium text-foreground">{d.domainName}</span>
                {!isEmptyBlocks(d.expectedChallenges) ? (
                  <DocEditor
                    key={JSON.stringify(d.expectedChallenges)}
                    features="notes"
                    density="compact"
                    editable={false}
                    initialContent={d.expectedChallenges}
                    className="mt-1 text-sm text-muted-foreground"
                  />
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">Not described yet</p>
                )}
              </div>
              {canEdit && <IconButton label={`Edit ${d.domainName}`} icon={Pencil} onClick={() => setEditId(d.id)} />}
            </div>
          ),
        )}
      </div>
    </RailGroup>
  );
}

function DomainScopeEditRow({
  row,
  busy,
  onCancel,
  onSave,
}: {
  row: LoaderData["application"]["domains"][number];
  busy: boolean;
  onCancel: () => void;
  onSave: (expectedChallenges: unknown) => void;
}) {
  const [challenges, setChallenges] = useState<unknown>(row.expectedChallenges);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(isEmptyBlocks(challenges) ? null : challenges);
      }}
      className="flex flex-col gap-2 py-3"
    >
      <span className="text-sm font-medium text-foreground">{row.domainName}</span>
      <DocEditor
        features="notes"
        density="compact"
        initialContent={row.expectedChallenges}
        onChange={setChallenges}
        placeholder="What should this domain deliver?"
        className="rounded-xl border bg-card py-2"
      />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClasses("ghost")}>
          Cancel
        </button>
        <button type="submit" disabled={busy} className={buttonClasses("primary")}>
          Save
        </button>
      </div>
    </form>
  );
}


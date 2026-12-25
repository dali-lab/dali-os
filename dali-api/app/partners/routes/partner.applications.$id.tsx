import { Notice } from "~/components/ui/Notice";
import { PageTitle } from "~/components/PageTitle";
import { STAGE_TONE } from "../lib/partner-home";
import { useState } from "react";
import { cn } from "~/lib/cn";
import { useOsChrome } from "~/components/os-chrome";
import { Form, Link, useLoaderData, useNavigation, useRevalidator } from "react-router";
import { FileSignature, Download, Maximize2, ShieldCheck, ScrollText, Home } from "lucide-react";
import { RequestMeetingModal } from "~/partners/components/RequestMeetingModal";
import { PartnerMeetingsSection } from "~/partners/components/PartnerMeetingsSection";
import { PartnerPeopleCard } from "~/partners/components/PartnerPeopleCard";
import { PartnerEmailsSection } from "~/partners/components/PartnerEmailsSection";
import { PartnerSowEditor } from "~/partners/components/PartnerSowEditor";
import { SowApproveButton } from "~/partners/components/SowApproveButton";
import type { Route } from "./+types/partner.applications.$id";
import { prisma } from "~/lib/db.server";
import { updatePartnerApplication } from "~/partners/lib/partner-application-update.server";
import { resolvePhotoUrl } from "~/lib/photo";
import { fullName, termCodeLabel } from "~/lib/display";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import {
  listPartnerApplicationMeetings,
  listPartnerMeetingRequests,
} from "~/partners/lib/partner-meetings.server";
import { partnerContractStatus } from "~/partners/lib/partner-contract.server";
import { CONTRACT_SIGNER_SELECT, pickContractSigner } from "~/partners/lib/partner-contract";
import { listPartnerVisibleEmails } from "~/partners/lib/partner-emails.server";
import { partnerApplicationScope } from "~/partners/lib/partner-application-view.server";
import {
  approveSowAsPartner,
  loadSowApproval,
  loadSowEditorSession,
} from "~/partners/lib/partner-sow-view.server";
import { sowStatus } from "~/partners/lib/partner-sow";
import { AnswerValue } from "~/forms/components/AnswerValue";
import { formAnswerRows, type FormAnswerRow } from "~/forms/lib/answer-rows.server";
import type { Question } from "~/types";
import { SaveBar } from "~/components/ui/SaveBar";
import { useFormDirty } from "~/hooks/useFormDirty";
import { Pill } from "~/components/ui/Pill";
import { Tooltip } from "~/components/ui/floating";
import { PresenceBar } from "~/components/collab/PresenceBar";
import { NOT_APPLICANT_ERROR, PARTNER_EDITABLE_STAGES, PARTNER_STAGE_LABELS, PARTNER_TRACK_NODES, partnerTrackIndex, type PartnerStage } from "../lib/partner-application";
import { TextInput } from "~/components/ui/TextInput";

export const meta: Route.MetaFunction = ({ data }) => {
  const t = (data as { application?: { title: string } } | undefined)?.application?.title;
  return [{ title: t ? `${t} · DALI OS` : "Application · DALI OS" }];
};

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const app = (data as { application?: { iconEmoji: string | null; title: string } } | undefined)?.application;
    return [
      { label: "Home", to: "/partner", icon: <Home className="size-icon-sm" /> },
      {
        label: app?.title ?? "Application",
        emoji: app?.iconEmoji ?? null,
        icon: <ScrollText className="size-icon-sm" />,
      },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const ctx = await requirePartnerAccount(request);
  const { auth } = ctx;

  const application = await prisma.partnerApplication.findFirst({
    where: partnerApplicationScope(ctx, params.id),
    select: {
      id: true,
      title: true,
      iconEmoji: true,
      stage: true,
      createdAt: true,
      resultingProjectId: true,
      sowState: true,
      ...CONTRACT_SIGNER_SELECT,
      pi: { select: { firstName: true, lastName: true, daliEmail: true, photoUrl: true } },
      targetTerms: { orderBy: { term: { sortKey: "asc" } }, select: { term: { select: { code: true } } } },
      domains: { select: { expectedMembers: true, domain: { select: { displayName: true } } } },
      formSubmission: { select: { answers: true, formVersion: { select: { questions: true } } } },
    },
  });
  if (!application) throw new Response("Not found", { status: 404 });

  const formAnswers: FormAnswerRow[] = application.formSubmission
    ? await formAnswerRows(
        (application.formSubmission.formVersion.questions as unknown as Question[]) ?? [],
        (application.formSubmission.answers as Record<string, unknown>) ?? {},
      )
    : [];

  const hasSow = application.sowState !== "Draft";
  const [meetings, meetingRequests, contractStatus, emails, approval, session] = await Promise.all([
    listPartnerApplicationMeetings(application.id),
    listPartnerMeetingRequests({ applicationId: application.id }),
    partnerContractStatus(application.id),
    listPartnerVisibleEmails(application.id),
    hasSow ? loadSowApproval(application.id) : Promise.resolve(null),
    hasSow ? loadSowEditorSession(request, auth.user) : Promise.resolve(null),
  ]);

  const { formSubmission: _f, pi, applicantContact, partnerOrg, ...applicationOut } = application;
  const signer = pickContractSigner({ applicantContact, partnerOrg });
  const isApplicant = applicantContact?.id === ctx.contact.id;
  const daliContact = pi
    ? { name: fullName(pi), email: pi.daliEmail, photoUrl: await resolvePhotoUrl(pi.photoUrl) }
    : null;

  return {
    application: { ...applicationOut, submittedBy: applicantContact?.name ?? null },
    daliContact,
    contractStatus,
    isContractSigner: signer?.contactId === ctx.contact.id,
    contractSignerName: signer?.name ?? null,
    formAnswers,
    isApplicant,
    canEditDetails: isApplicant && PARTNER_EDITABLE_STAGES.includes(application.stage),
    meetingStage:
      application.stage === "New" || application.stage === "Interview" || application.stage === "Deciding",
    meetings,
    pendingMeetingRequests: meetingRequests.pending,
    declinedMeetingRequests: meetingRequests.declined,
    emails: emails.map((e) => ({ ...e, sentAt: e.sentAt.toISOString() })),
    approval,
    session,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const ctx = await requirePartnerAccount(request);
  const application = await prisma.partnerApplication.findFirst({
    where: partnerApplicationScope(ctx, params.id),
    select: { id: true, stage: true, sowState: true, applicantContactId: true },
  });
  if (!application) throw new Response("Not found", { status: 404 });
  if (application.applicantContactId !== ctx.contact.id) return { error: NOT_APPLICANT_ERROR };

  const form = await request.formData();
  const intent = (form.get("intent") as string | null) ?? "title";

  if (intent === "sow-accept") return approveSowAsPartner(application, ctx.auth.user.sub);

  if (!PARTNER_EDITABLE_STAGES.includes(application.stage)) {
    return { error: "This application is no longer editable." };
  }
  const title = (form.get("title") as string | null)?.trim() ?? "";
  if (!title) return { error: "A title is required." };
  await updatePartnerApplication(application.id, { title }, { actorUserId: ctx.auth.user.sub, request });
  return { ok: true };
}

const DECISION_NODE_INDEX = PARTNER_TRACK_NODES.indexOf("Decision");

function StageTimeline({ stage, resultingProjectId }: { stage: PartnerStage; resultingProjectId: string | null }) {
  const activeIndex = partnerTrackIndex({ stage, resultingProjectId });
  const declinedHere = stage === "Rejected" && activeIndex === DECISION_NODE_INDEX;
  return (
    <ol className="flex items-center gap-2 text-xs">
      {PARTNER_TRACK_NODES.map((label, i) => {
        const atDecision = i === DECISION_NODE_INDEX && i === activeIndex;
        const displayLabel = atDecision ? PARTNER_STAGE_LABELS[stage] : label;
        return (
          <li key={label} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-6 bg-border" />}
            <Pill
              dot={declinedHere && atDecision ? "stopped" : i < activeIndex ? "done" : i === activeIndex ? STAGE_TONE[stage] : "unset"}
              className={i > activeIndex ? "text-os-muted" : undefined}
            >
              {displayLabel}
            </Pill>
          </li>
        );
      })}
    </ol>
  );
}

const shortDate = (iso: string | Date) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

export default function PartnerApplicationDetail({ actionData }: Route.ComponentProps) {
  const chrome = useOsChrome();
  const {
    application,
    daliContact,
    contractStatus,
    isContractSigner,
    contractSignerName,
    formAnswers,
    isApplicant,
    canEditDetails,
    meetingStage,
    meetings,
    pendingMeetingRequests,
    declinedMeetingRequests,
    emails,
    approval,
    session,
  } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const saving = navigation.state !== "idle" && navigation.formMethod?.toLowerCase() === "post";
  const error = actionData && "error" in actionData ? (actionData.error ?? null) : null;
  const form = useFormDirty({ saving, error });
  const [requestingMeeting, setRequestingMeeting] = useState(false);

  const canRequestMeeting = meetingStage && isApplicant;
  const submitter = application.submittedBy ?? "the person who submitted it";
  const status = approval ? sowStatus(application.sowState, approval) : null;
  const terms = application.targetTerms.map((t) => termCodeLabel(t.term.code)).join(", ");
  const work = application.domains
    .map((d) => `${d.domain.displayName}${d.expectedMembers ? ` (~${d.expectedMembers})` : ""}`)
    .join(", ");
  const summary = [terms, work].filter(Boolean).join(" · ");
  const submitted = [
    `Application · Submitted ${shortDate(application.createdAt)}`,
    application.submittedBy ? `by ${application.submittedBy}` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{submitted}</p>
          <PageTitle>{application.title}</PageTitle>
          {summary && <p className="mt-1 text-sm text-muted-foreground">{summary}</p>}
        </div>
        <StageTimeline stage={application.stage as PartnerStage} resultingProjectId={application.resultingProjectId} />
      </div>

      {application.stage === "Accepted" && application.resultingProjectId && (
        <Link
          to={`/partner/projects/${application.resultingProjectId}`}
          className="rounded-os-card border border-os-accent-ink/30 bg-os-accent-ink/10 px-5 py-4 text-sm font-medium text-os-accent-ink transition hover:bg-os-accent-ink/15"
        >
          This application became a project. Open the project
        </Link>
      )}

      {error && !form.dirty && <Notice tone="danger">{error}</Notice>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {canEditDetails && (
            <section className="rounded-os-card bg-card p-5 border border-border">
              <Form key={form.formKey} ref={form.formRef} method="post" className="os-form flex flex-col gap-4">
                <div>
                  <label className="os-field-label mb-1.5 block">Title</label>
                  <TextInput name="title" defaultValue={application.title} required />
                </div>
                <SaveBar
                  className="-mx-5 -mb-5 rounded-b-os-card"
                  dirty={form.dirty}
                  saving={saving}
                  error={form.error}
                  onDiscard={form.discard}
                />
              </Form>
            </section>
          )}

          {status && approval && session && (
            <section className="rounded-os-card bg-card p-5 border border-border">
              <PartnerSowEditor
                applicationId={application.id}
                collabToken={session.collabToken}
                userName={session.userName}
                userId={session.currentUserId}
                editable={isApplicant}
                above={
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <h2 className={chrome.sectionTitle}>Statement of work</h2>
                      <Pill dot={status.pill.tone}>{status.pill.label}</Pill>
                    </div>
                    <div className="flex items-center gap-2">
                      <PresenceBar />
                      <Tooltip content="Open as full page">
                        <Link
                          to={`/partner/applications/${application.id}/sow`}
                          aria-label="Open as full page"
                          className="inline-flex rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
                        >
                          <Maximize2 className="size-icon" aria-hidden />
                        </Link>
                      </Tooltip>
                    </div>
                  </div>
                }
                className="rounded-lg border border-border bg-card py-2"
              />
              <div className="mt-3 flex items-center justify-end gap-3">
                {status.approveLabel && isApplicant ? (
                  <SowApproveButton label={status.approveLabel} />
                ) : status.approveLabel ? (
                  <p className="text-sm text-muted-foreground">Waiting for {submitter} to approve</p>
                ) : (
                  status.approvedNote && <p className="text-sm text-muted-foreground">{status.approvedNote}</p>
                )}
              </div>
            </section>
          )}

          <PartnerEmailsSection emails={emails} replyTo={daliContact?.email ?? null} />

          {formAnswers.length > 0 && (
            <section className="rounded-os-card bg-card p-5 border border-border">
              <h2 className={cn(chrome.sectionTitle, "mb-3")}>Application answers</h2>
              <dl className="flex flex-col gap-4">
                {formAnswers.map((row) => (
                  <div key={row.key}>
                    <dt className="mb-1 text-xs font-medium text-muted-foreground">{row.label}</dt>
                    <dd className="whitespace-pre-wrap text-sm text-foreground"><AnswerValue value={row.value} files={row.files} kind={row.kind} /></dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <PartnerMeetingsSection
            meetings={meetings}
            pendingRequests={pendingMeetingRequests}
            declinedRequests={declinedMeetingRequests}
            onRequest={canRequestMeeting ? () => setRequestingMeeting(true) : undefined}
            onRequestAnother={canRequestMeeting ? () => setRequestingMeeting(true) : undefined}
            hint={meetingStage && !isApplicant ? `${submitter} arranges meetings for this application.` : undefined}
          />
          <PartnerPeopleCard title="DALI contact" people={daliContact ? [daliContact] : []} />
          {contractStatus.state !== "NotSent" && (
            <section className="rounded-os-card bg-card p-5 border border-border">
              <h2 className={cn(chrome.sectionTitle, "mb-3")}>Contract</h2>
              {contractStatus.state === "Sent" && !isContractSigner && (
                <p className="text-sm text-muted-foreground">
                  Waiting for {contractSignerName ?? "the primary contact"} to sign
                </p>
              )}
              {contractStatus.state === "Sent" && isContractSigner && (
                <Link
                  to={`/partner/applications/${application.id}/sign-contract`}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-os-accent-ink hover:underline"
                >
                  <FileSignature className="size-icon" /> Review and sign
                </Link>
              )}
              {contractStatus.state === "Signed" && (
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="inline-flex items-center gap-1.5 text-os-green">
                    <ShieldCheck className="size-icon" />
                    Signed{contractStatus.signedAt ? ` ${shortDate(contractStatus.signedAt)}` : ""}
                  </span>
                  {contractStatus.pdfUrl && (
                    <a href={contractStatus.pdfUrl} className="inline-flex items-center gap-1 text-os-accent-ink hover:underline">
                      <Download className="size-icon-sm" /> PDF
                    </a>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {requestingMeeting && (
        <RequestMeetingModal
          scope={{ applicationId: application.id }}
          onClose={() => setRequestingMeeting(false)}
          onSent={() => revalidator.revalidate()}
        />
      )}
    </div>
  );
}

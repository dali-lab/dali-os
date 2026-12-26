import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { Pill } from "~/components/ui/Pill";
import { redirect, useLoaderData } from "react-router";
import { useOsChrome } from "~/components/os-chrome";
import type { Route } from "./+types/partner.applications.$id.sow";
import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { partnerApplicationScope } from "~/partners/lib/partner-application-view.server";
import {
  approveSowAsPartner,
  loadSowApproval,
  loadSowEditorSession,
  loadSowShared,
} from "~/partners/lib/partner-sow-view.server";
import { sowMetaLine, sowStatus } from "~/partners/lib/partner-sow";
import { PartnerSowEditor } from "~/partners/components/PartnerSowEditor";
import { SowApproveButton } from "~/partners/components/SowApproveButton";
import { PresenceBar } from "~/components/collab/PresenceBar";
import { NOT_APPLICANT_ERROR } from "~/partners/lib/partner-application";

export const meta: Route.MetaFunction = () => [{ title: "Statement of work · DALI OS" }];

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const app = (data as { application?: { id: string; title: string; iconEmoji: string | null } } | undefined)
      ?.application;
    return [
      LISTS.partnerHome,
      {
        label: app?.title ?? "Application",
        to: app ? `/partner/applications/${app.id}` : undefined,
        emoji: app?.iconEmoji ?? null,
      },
      { label: "Statement of work" },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const ctx = await requirePartnerAccount(request);
  const application = await prisma.partnerApplication.findFirst({
    where: partnerApplicationScope(ctx, params.id),
    select: {
      id: true,
      title: true,
      iconEmoji: true,
      sowState: true,
      applicantContactId: true,
      applicantContact: { select: { name: true } },
    },
  });
  if (!application) throw new Response("Not found", { status: 404 });
  if (application.sowState === "Draft") throw redirect(`/partner/applications/${application.id}`);

  const [approval, shared, session] = await Promise.all([
    loadSowApproval(application.id),
    loadSowShared(application.id),
    loadSowEditorSession(request, ctx.auth.user),
  ]);
  const { applicantContactId, applicantContact, ...app } = application;
  return {
    application: app,
    isApplicant: applicantContactId === ctx.contact.id,
    submittedBy: applicantContact.name,
    approval,
    metaLine: sowMetaLine(application.sowState, approval, shared),
    session,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const ctx = await requirePartnerAccount(request);
  const application = await prisma.partnerApplication.findFirst({
    where: partnerApplicationScope(ctx, params.id),
    select: { id: true, sowState: true, applicantContactId: true },
  });
  if (!application) throw new Response("Not found", { status: 404 });
  if (application.applicantContactId !== ctx.contact.id) return { error: NOT_APPLICANT_ERROR };
  const form = await request.formData();
  if (form.get("intent") === "sow-accept") return approveSowAsPartner(application, ctx.auth.user.sub);
  return { error: "Unknown action." };
}

export default function PartnerSowPage() {
  const chrome = useOsChrome();
  const { application, isApplicant, submittedBy, approval, metaLine, session } = useLoaderData<typeof loader>();
  const status = sowStatus(application.sowState, approval);

  return (
    <div className="flex flex-col gap-4">
      <PartnerSowEditor
        applicationId={application.id}
        collabToken={session.collabToken}
        userName={session.userName}
        userId={session.currentUserId}
        editable={isApplicant}
        className="rounded-os-card bg-card py-2 border border-border"
        above={
          <div className="mb-2 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <PageTitle>Statement of work</PageTitle>
                {status && <Pill dot={status.pill.tone}>{status.pill.label}</Pill>}
              </div>
              {metaLine && <p className="mt-1 text-sm text-muted-foreground">{metaLine}</p>}
            </div>
            <div className="flex items-center gap-3">
              {status?.approveLabel &&
                (isApplicant ? (
                  <SowApproveButton label={status.approveLabel} />
                ) : (
                  <p className="text-sm text-muted-foreground">Waiting for {submittedBy} to approve</p>
                ))}
              <PresenceBar />
            </div>
          </div>
        }
      />
    </div>
  );
}

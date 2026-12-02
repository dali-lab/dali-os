import { useLoaderData } from "react-router";
import { FolderKanban } from "lucide-react";
import type { Route } from "./+types/partner.projects.$id";
import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { partnerHasProjectAccess } from "~/partners/lib/partner-access";
import {
  loadPartnerProjectView,
  resolvePartnerProjectOrgId,
} from "~/partners/lib/partner-project-view.server";
import { defaultReturnTerm, startProjectReturn } from "~/partners/lib/partner-returns.server";
import { isFeatureEnabledForEveryone } from "~/lib/feature-flags.server";
import { PartnerProjectHubView } from "~/partners/components/PartnerProjectHubView";

export const meta: Route.MetaFunction = ({ data }) => {
  const n = (data as { project?: { name: string } } | undefined)?.project?.name;
  return [{ title: n ? `${n} · DALI OS` : "Project · DALI OS" }];
};

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const project = (data as { project?: { name: string; iconEmoji: string | null } } | undefined)?.project;
    return [
      {
        label: project?.name ?? "Project",
        emoji: project?.iconEmoji ?? null,
        icon: <FolderKanban className="h-3.5 w-3.5" />,
      },
    ];
  },
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const ctx = await requirePartnerAccount(request);
  if (!(await partnerHasProjectAccess(ctx.auth.user.sub, params.id!))) {
    throw new Response("Not found", { status: 404 });
  }

  const partnerOrgId = await resolvePartnerProjectOrgId(
    params.id!,
    ctx.memberships.map((m) => m.orgId),
  );

  const data = await loadPartnerProjectView(
    params.id!,
    partnerOrgId,
    { email: ctx.contact.email },
    {
      productTracking: await isFeatureEnabledForEveryone("product-tracking", request),
      viewerUserId: ctx.auth.user.sub,
    },
  );
  if (!data) throw new Response("Not found", { status: 404 });
  return data;
}

const RETURN_ERRORS = {
  "already-open": "A request for another term is already open.",
  "no-terms": "There is no term to request yet.",
  "no-contact": "The request could not be sent. Email the DALI team and they will set it up.",
  "not-found": "This project could not be found.",
} as const;

export async function action({ request, params }: Route.ActionArgs) {
  const ctx = await requirePartnerAccount(request);
  const projectId = params.id!;
  if (!(await partnerHasProjectAccess(ctx.auth.user.sub, projectId))) {
    throw new Response("Not found", { status: 404 });
  }
  const link = await prisma.projectPartner.findFirst({
    where: { projectId, partnerOrgId: { in: ctx.memberships.map((m) => m.orgId) } },
    select: { id: true, endedAt: true },
  });
  if (!link) throw new Response("Not found", { status: 404 });

  const form = await request.formData();
  if (form.get("intent") !== "request-return") return { error: "Unknown action." };

  const term = await defaultReturnTerm();
  if (!term) return { error: RETURN_ERRORS["no-terms"] };
  const result = await startProjectReturn({
    projectId,
    targetTermIds: [term.id],
    actorUserId: ctx.auth.user.sub,
  });
  if (!result.ok) return { error: RETURN_ERRORS[result.error] };
  return { ok: true };
}

export default function PartnerProjectView() {
  const data = useLoaderData<typeof loader>();
  return (
    <PartnerProjectHubView
      data={data}
      pageHref={(pageId) => `/partner/projects/${data.project.id}/pages/${pageId}`}
      requestMeetingScope={{ projectId: data.project.id }}
    />
  );
}

import { LISTS } from "~/lib/page-trails";
import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/confidentiality-agreements.$id";
import { prisma } from "~/lib/db.server";
import { HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";
import { logAuditEvent } from "~/lib/audit";
import { requireAuth, hasLabMemberRecord } from "~/lib/auth";
import { renameAgreement, saveSigningVersion } from "~/signing/lib/document.server";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isDomainLead, isAdmin } from "~/lib/roles";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { ConfidentialityAgreementDetail } from "~/hiring/components/ConfidentialityAgreementDetail";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.hiringLibrary,
    { label: (data as { agreement?: { name?: string } }).agreement?.name || "Confidentiality agreement" },
  ],
};

export const meta: Route.MetaFunction = ({ data }) => {
  const name = (data as any)?.agreement?.name;
  return [{ title: `${name || "Confidentiality agreement"} · DALI OS` }];
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);

  const [hiringLead, domainLead, admin] = await Promise.all([
    isCore(auth.user.sub),
    isDomainLead(auth.user.sub),
    isAdmin(auth.user.sub),
  ]);
  if (!hiringLead && !domainLead && !admin) return redirect("/");

  const agreement = await prisma.signingDocument.findFirst({
    where: { id: params.id, gateScope: "HiringCycle" },
    include: {
      versions: {
        include: { createdBy: { select: HIRING_STAFF_USER_SELECT } },
        orderBy: { versionNumber: "desc" },
      },
    },
  });
  if (!agreement) return redirect("/hiring");

  return {
    agreement: {
      ...agreement,
      // Convert-on-read: legacy ProseMirror bodies → block JSON for DocEditor.
      versions: agreement.versions.map((v) => ({ ...v, body: ensureBlocks(v.body) })),
    },
    canEdit: hiringLead || domainLead || admin,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const [hiringLead, domainLead, admin] = await Promise.all([
    isCore(auth.user.sub),
    isDomainLead(auth.user.sub),
    isAdmin(auth.user.sub),
  ]);
  if (!hiringLead && !domainLead && !admin) return redirect("/");

  if (!(await hasLabMemberRecord(auth))) return redirectToLogin(request);

  const hiringAgreement = await prisma.signingDocument.findFirst({
    where: { id: params.id, gateScope: "HiringCycle" },
    select: { id: true, name: true },
  });
  if (!hiringAgreement) return redirect("/hiring");

  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  if (intent === "create-version") {
    const bodyRaw = formData.get("body") as string;
    let body: unknown;
    try {
      body = JSON.parse(bodyRaw);
    } catch {
      return { error: "Body must be valid JSON" };
    }
    // New versions store BLOCK JSON (stale ProseMirror payloads convert).
    body = ensureBlocks(body);

    // Confidentiality agreements are plain text signed by a single member
    // role, and have no draft step — publish on create so they're bindable.
    const saved = await saveSigningVersion({
      documentId: params.id!,
      body,
      roles: ["member"],
      publishNow: true,
      actorId: auth.user.sub,
      request,
    });
    await logAuditEvent({
      action: "confidentiality.version.create",
      userId: auth.user.sub,
      targetId: saved.versionId,
      metadata: { documentId: params.id },
      request,
    });

    return redirect(`/hiring/confidentiality-agreements/${params.id}`);
  }

  if (intent === "rename") {
    const name = (formData.get("name") as string)?.trim();
    if (!name) return { error: "Name is required" };
    const result = await renameAgreement({
      documentId: params.id!,
      name,
      userId: auth.user.sub,
      request,
    });
    if ("error" in result) return result;
    await logAuditEvent({
      action: "confidentiality.rename",
      userId: auth.user.sub,
      targetId: params.id,
      metadata: { before: hiringAgreement.name, after: name },
      request,
    });
    return redirect(`/hiring/confidentiality-agreements/${params.id}`);
  }

  return null;
}

export default function ConfidentialityAgreementPage() {
  const { agreement } = useLoaderData<typeof loader>();
  return <ConfidentialityAgreementDetail key={agreement.id} />;
}

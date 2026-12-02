import { redirect } from "react-router";
import type { Route } from "./+types/confidentiality-agreements.$id";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { logAuditEvent } from "~/lib/audit";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isDomainLead, isAdmin } from "~/lib/roles";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { ConfidentialityAgreementDetail } from "~/hiring/components/ConfidentialityAgreementDetail";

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
        include: { createdBy: true },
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

  const member = await prisma.dALIMember.findUnique({
    where: { userId: auth.user.sub },
  });
  if (!member) return redirectToLogin(request);

  const hiringAgreement = await prisma.signingDocument.findFirst({
    where: { id: params.id, gateScope: "HiringCycle" },
    select: { id: true },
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

    const lastVersion = await prisma.signingDocumentVersion.findFirst({
      where: { documentId: params.id },
      orderBy: { versionNumber: "desc" },
    });
    const versionNumber = (lastVersion?.versionNumber ?? 0) + 1;

    const created = await prisma.signingDocumentVersion.create({
      data: {
        documentId: params.id!,
        versionNumber,
        body: body as object,
        // Confidentiality agreements are plain text signed by a single member
        // role, and have no draft step — publish on create so they're bindable.
        roles: ["member"],
        publishedAt: new Date(),
        createdById: auth.user.sub,
      },
    });

    await logAuditEvent({
      action: "confidentiality.version.create",
      userId: auth.user.sub,
      targetId: created.id,
      metadata: { documentId: params.id, versionNumber },
      request,
    });

    return redirect(`/hiring/confidentiality-agreements/${params.id}`);
  }

  if (intent === "rename") {
    const name = (formData.get("name") as string)?.trim();
    if (!name) return { error: "Name is required" };
    const before = await prisma.signingDocument.findUnique({
      where: { id: params.id },
      select: { name: true },
    });
    await prisma.signingDocument.update({
      where: { id: params.id },
      data: { name },
    });
    await logAuditEvent({
      action: "confidentiality.rename",
      userId: auth.user.sub,
      targetId: params.id,
      metadata: { before: before?.name ?? null, after: name },
      request,
    });
    return redirect(`/hiring/confidentiality-agreements/${params.id}`);
  }

  return null;
}

export default ConfidentialityAgreementDetail;

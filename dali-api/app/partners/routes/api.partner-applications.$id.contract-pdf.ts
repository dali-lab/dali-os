import type { Route } from "./+types/api.partner-applications.$id.contract-pdf";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { redirectToLogin } from "~/lib/login-next";
import { renderDocumentPdf, safeFilename } from "~/lib/pdf/document-pdf.server";
import { getSignedCopyBody } from "~/signing/lib/state.server";
import { partnerApplicationScope } from "~/partners/lib/partner-application-view.server";
import { partnerContractStatus } from "~/partners/lib/partner-contract.server";
import type { PMNode } from "~/collab/export-html";
import type { DocBlock } from "~/collab/blocknote-server";

const notFound = () => new Response("Not found", { status: 404 });

async function canSeeApplication(userSub: string, applicationId: string): Promise<boolean> {
  if (await isCore(userSub)) {
    const row = await prisma.partnerApplication.findUnique({ where: { id: applicationId }, select: { id: true } });
    return row !== null;
  }
  const contact = await prisma.partnerContact.findUnique({
    where: { userId: userSub },
    select: { id: true, memberships: { where: { endedAt: null }, select: { orgId: true } } },
  });
  if (!contact) return false;
  const row = await prisma.partnerApplication.findFirst({
    where: partnerApplicationScope({ contact, memberships: contact.memberships }, applicationId),
    select: { id: true },
  });
  return row !== null;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await canSeeApplication(auth.user.sub, params.id))) return notFound();

  const status = await partnerContractStatus(params.id);
  if (status.state !== "Signed" || !status.bindingId) return notFound();

  const [binding, signature] = await Promise.all([
    prisma.signingBinding.findUnique({
      where: { id: status.bindingId },
      select: { document: { select: { name: true } }, version: { select: { body: true } } },
    }),
    prisma.signingSignature.findFirst({
      where: { bindingId: status.bindingId, roleKey: "member" },
      orderBy: { signedAt: "desc" },
      select: { signerUserId: true },
    }),
  ]);
  if (!binding || !signature) return notFound();

  const body =
    (await getSignedCopyBody(status.bindingId, signature.signerUserId, "member")) ?? binding.version.body;

  let pdf: Buffer;
  try {
    pdf = await renderDocumentPdf(binding.document.name, body as PMNode | DocBlock[]);
  } catch (err) {
    console.error("[partners] contract PDF render failed:", err);
    return new Response("Could not render this contract as a PDF.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safeFilename(binding.document.name, "contract")}.pdf"`,
    },
  });
}

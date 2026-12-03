// Resource route — streams a Core view of a member's signed copy as PDF.
// Auth mirrors core.agreements.$id.signature.$sigId.tsx loader exactly.

import { redirect } from "react-router";
import type { Route } from "./+types/core.agreements.$id.signature.$sigId.pdf";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { fullName } from "~/lib/display";
import { renderDocumentPdf, safeFilename } from "~/lib/pdf/document-pdf.server";
import { getSignedCopyBodyForSignature } from "~/signing/lib/state.server";
import type { PMNode } from "~/collab/export-html";
import type { DocBlock } from "~/collab/blocknote-server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const sig = await prisma.signingSignature.findUnique({
    where: { id: params.sigId },
    select: {
      id: true,
      bindingId: true,
      signerUserId: true,
      roleKey: true,
      versionId: true,
      typedName: true,
      frozenBody: true,
      signer: { select: { firstName: true, lastName: true } },
      binding: { select: { documentId: true, termId: true } },
      version: {
        select: { body: true, document: { select: { name: true } } },
      },
    },
  });
  if (!sig || sig.binding.documentId !== params.id) {
    return redirect(`/core/agreements/${params.id}`);
  }

  const body = await getSignedCopyBodyForSignature(sig);
  const title = sig.version.document.name;
  const filename = `${safeFilename(title, "signed")}-${safeFilename(fullName(sig.signer) || sig.typedName, "signed")}.pdf`;

  // A render failure must return a readable error, not the SPA's HTML error
  // document (a component-less resource route otherwise falls through to the
  // root error boundary, and the browser "downloads" that HTML as the PDF).
  let pdf: Buffer;
  try {
    pdf = await renderDocumentPdf(title, body as PMNode | DocBlock[]);
  } catch (err) {
    console.error("[signing] signed-copy PDF render failed:", err);
    return new Response("Could not render this signed copy as a PDF.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  await logAuditEvent({
    action: "signing.signature.download",
    userId: auth.user.sub,
    targetId: sig.id,
    metadata: { documentId: params.id, signerUserId: sig.signerUserId },
    request,
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${filename}"`,
    },
  });
}

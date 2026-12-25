// Core view of ONE member's completed, signed copy of an agreement — the
// frozen archival body (captured field values + resolved variables baked in)
// plus signing metadata. PDF download lives at the sibling resource route.

import { PageTitle } from "~/components/PageTitle";
import { redirect, useLoaderData } from "react-router";
import { Download, ShieldCheck } from "lucide-react";
import type { Route } from "./+types/core.agreements.$id.signature.$sigId";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore } from "~/lib/roles";
import { fullName, formatDateTime } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { buttonClasses } from "~/components/ui/Button";
import { SignedCopy } from "~/signing/components/SignedCopy";
import { signedCopyView } from "~/signing/lib/signed-copy.server";
import { getSignedCopyBodyForSignature } from "~/signing/lib/state.server";

export const meta: Route.MetaFunction = () => [{ title: "Signed copy · Core · DALI OS" }];

export const handle = {
  // Flat route: the opaque :id/:sigId segments carry no readable trail, so
  // declare it explicitly back to the agreement (replaces the inline back link).
  breadcrumbTrail: (
    data: { documentId: string; documentName: string } | undefined,
  ) => {
    if (!data) return null;
    return [
      { label: "Core", to: "/core" },
      { label: "Agreements", to: "/core/agreements" },
      { label: data.documentName, to: `/core/agreements/${data.documentId}` },
      { label: "Signed copy" },
    ];
  },
};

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
      versionId: true,
      roleKey: true,
      typedName: true,
      ip: true,
      userAgent: true,
      signedAt: true,
      frozenBody: true,
      signer: { select: { firstName: true, lastName: true } },
      binding: { select: { documentId: true, termId: true } },
      version: {
        select: { versionNumber: true, body: true, document: { select: { name: true } } },
      },
    },
  });
  // 404 → back to the agreement; also guard the signature belongs to this doc.
  if (!sig || sig.binding.documentId !== params.id) {
    return redirect(`/core/agreements/${params.id}`);
  }

  const copy = signedCopyView(await getSignedCopyBodyForSignature(sig));
  return {
    documentId: params.id,
    signatureId: sig.id,
    documentName: sig.version.document.name,
    versionNumber: sig.version.versionNumber,
    // Label with the signer's ACCOUNT name (typedName often holds just the
    // initials they typed into a field); fall back only if the relation is gone.
    signerName: fullName(sig.signer) || sig.typedName || "Unknown",
    roleKey: sig.roleKey,
    signedAt: sig.signedAt,
    ip: sig.ip,
    userAgent: sig.userAgent,
    legacyHtml: copy.legacyHtml,
    blocks: copy.blocks,
  };
}

export default function SignatureViewPage() {
  const data = useLoaderData<typeof loader>();
  const tz = useUserTimeZone();

  return (
    <div className="max-w-3xl mx-auto py-8 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-icon-lg text-os-green" />
            <PageTitle>{data.documentName}</PageTitle>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Signed by <strong>{data.signerName}</strong> ({data.roleKey}) ·{" "}
            {formatDateTime(data.signedAt, tz)} · v{data.versionNumber}
          </p>
          {data.ip && (
            <p className="text-xs text-muted-foreground/70">
              IP {data.ip}
              {data.userAgent ? ` · ${data.userAgent}` : ""}
            </p>
          )}
        </div>
        <a
          href={`/core/agreements/${data.documentId}/signature/${data.signatureId}/pdf`}
          className={buttonClasses("secondary", "md", "shrink-0")}
        >
          <Download className="size-icon" /> PDF
        </a>
      </div>

      <SignedCopy legacyHtml={data.legacyHtml} blocks={data.blocks} className="p-8" />
    </div>
  );
}

// Partner-portal contract signing. Parallel to app/signing/routes/sign.
// $bindingId.tsx, but gated by contact ownership (requirePartnerAccount)
// instead of the generic member-audience cohort check — a partner contact is
// a one-off recipient (scopeKey `partner-app:<id>`), never a member of
// SigningAudience's NewMembers/Members/Mentors/HiringParticipants/Group
// cohorts, so the generic /sign/:bindingId route would always redirect them
// away (see partner-contract.server.ts's header comment).

import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { buttonClasses } from "~/components/ui/Button";
import { redirect, Link, useLoaderData, useActionData } from "react-router";
import { ShieldCheck, Download } from "lucide-react";
import type { Route } from "./+types/partner.applications.$id.sign-contract";
import { prisma } from "~/lib/db.server";
import { requirePartnerAccount } from "~/partners/lib/partner-auth.server";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { collectSigningFields } from "~/lib/signing-fields";
import { recordSignature } from "~/signing/lib/sign.server";
import {
  partnerContractStatus,
  resolvePartnerContractVariables,
  onPartnerContractSigned,
} from "~/partners/lib/partner-contract.server";
import { partnerApplicationScope } from "~/partners/lib/partner-application-view.server";
import { CONTRACT_SIGNER_SELECT, pickContractSigner } from "~/partners/lib/partner-contract";
import { SigningFillView } from "~/signing/components/SigningFillView";

export const handle = {
  breadcrumbTrail: (data: unknown) => {
    const d = data as { applicationId?: string; title?: string };
    return [
      LISTS.partnerHome,
      { label: d.title ?? "Application", to: d.applicationId && `/partner/applications/${d.applicationId}` },
      { label: "Sign contract" },
    ];
  },
};

export const meta: Route.MetaFunction = ({ data }) => {
  const title = (data as { title?: string } | undefined)?.title;
  return [{ title: title ? `Sign contract · ${title} · DALI OS` : "Sign contract · DALI OS" }];
};

async function findSignableApplication(
  ctx: Awaited<ReturnType<typeof requirePartnerAccount>>,
  id: string,
) {
  const application = await prisma.partnerApplication.findFirst({
    where: partnerApplicationScope(ctx, id),
    select: { id: true, title: true, contractBindingId: true, ...CONTRACT_SIGNER_SELECT },
  });
  if (!application) throw new Response("Not found", { status: 404 });
  if (!application.contractBindingId) throw redirect(`/partner/applications/${application.id}`);
  if (pickContractSigner(application)?.contactId !== ctx.contact.id) {
    throw new Response("Not found", { status: 404 });
  }
  return { ...application, contractBindingId: application.contractBindingId };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const ctx = await requirePartnerAccount(request);

  const application = await findSignableApplication(ctx, params.id);

  const binding = await prisma.signingBinding.findUnique({
    where: { id: application.contractBindingId },
    select: {
      id: true,
      versionId: true,
      version: { select: { body: true } },
      signatures: {
        where: { signerUserId: ctx.contact.userId, roleKey: "member" },
        select: { versionId: true },
      },
    },
  });
  if (!binding) throw new Response("Not found", { status: 404 });

  const signed = binding.signatures.some((s) => s.versionId === binding.versionId);
  const body = ensureBlocks(binding.version.body);
  const variables = await resolvePartnerContractVariables(application.id);

  return {
    applicationId: application.id,
    title: application.title,
    bindingId: binding.id,
    body,
    fields: collectSigningFields(body),
    variables,
    signed,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const ctx = await requirePartnerAccount(request);
  const application = await findSignableApplication(ctx, params.id);

  const form = await request.formData();
  if ((form.get("intent") as string | null) !== "sign") return { error: "Unknown action." };

  let fieldValues: Record<string, unknown> = {};
  try {
    fieldValues = JSON.parse((form.get("fieldValues") as string) || "{}");
  } catch {
    return { error: "Could not read your inputs. Please try again." };
  }

  const status = await partnerContractStatus(application.id);
  if (status.state === "Signed") {
    return { error: "You've already signed this contract." };
  }

  const variables = await resolvePartnerContractVariables(application.id);
  const result = await recordSignature({
    bindingId: application.contractBindingId,
    signerUserId: ctx.contact.userId,
    fieldValues,
    request,
    roleKey: "member",
    variables,
  });
  if (!result.ok) return { error: result.error };

  await onPartnerContractSigned({
    applicationId: application.id,
    bindingId: application.contractBindingId,
  });

  return redirect(`/partner/applications/${application.id}/sign-contract`);
}

export default function SignPartnerContract() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const error = actionData && "error" in actionData ? actionData.error : null;

  if (data.signed) {
    return (
      <div className="max-w-reading mx-auto py-10 space-y-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="size-icon-xl text-accent-teal" />
          <PageTitle>You signed the contract for {data.title}</PageTitle>
        </div>
        <p className="text-sm text-muted-foreground">
          Thanks for signing. A copy has been emailed to you and is available to download below.
        </p>
        <div className="flex items-center gap-3">
          <a
            href={`/sign/${data.bindingId}/pdf`}
            className={buttonClasses("secondary")}
          >
            <Download className="size-icon" /> Download PDF
          </a>
          <Link
            to={`/partner/applications/${data.applicationId}`}
            className="text-sm text-os-accent-ink hover:underline"
          >
            Back to your application
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-reading mx-auto py-10 space-y-6">
      <PageTitle>{data.title}</PageTitle>
      <p className="text-sm text-muted-foreground">
        Please read the contract below and complete your fields to sign.
      </p>
      <SigningFillView
        body={data.body}
        variables={data.variables}
        fields={data.fields}
        next={null}
        error={error}
        signerRole="member"
      />
    </div>
  );
}

import type { Route } from "./+types/api.hiring.cycles.$cycleId.confidentiality.sign";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { logAuditEvent } from "~/lib/audit";
import { recordSignature } from "~/signing/lib/sign.server";

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  const cycleId = params.cycleId!;
  const binding = await prisma.signingBinding.findFirst({
    where: { cycleId, document: { gateScope: "HiringCycle" } },
    select: { id: true, versionId: true },
  });
  if (!binding) {
    return Response.json(
      { error: "No confidentiality agreement is bound to this cycle" },
      { status: 409 },
    );
  }

  const versionId = binding.versionId;
  const result = await recordSignature({
    bindingId: binding.id,
    signerUserId: auth.user.sub,
    fieldValues: {},
    request,
    sendReceipt: false,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 409 });
  }

  await logAuditEvent({
    action: "confidentiality.sign",
    userId: auth.user.sub,
    targetId: cycleId,
    metadata: { versionId },
    request,
  });

  return Response.json({ ok: true });
}

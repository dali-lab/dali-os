import { redirect } from "react-router";
import type { Route } from "./+types/core.agreements";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles, isCore } from "~/lib/roles";
import { coreHandle } from "~/core/coreNav";
import { logAuditEvent } from "~/lib/audit";
import { resolveFilingFolder, singletonSlot } from "~/drive/lib/drive-receivers.server";
import { editableFolderInRoot } from "~/drive/lib/drive-roots.server";
import type {
  SigningGateScope,
  SigningAudience,
  SigningCadence,
  SigningDocumentKind,
} from "~/generated/prisma/enums";
import { getAgreementsOverview } from "~/signing/lib/console.server";
import { resolveTermFilter } from "~/lib/terms";
import { activateVersion } from "~/signing/lib/activate.server";
import { notifySignRequest } from "~/signing/lib/notify.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadAgreementsNeedsCore } from "~/signing/lib/needs-core.server";
import { AgreementsConsole } from "~/signing/components/AgreementsConsole";
import { SCOPES, AUDIENCES, CADENCES, REMIND_THROTTLE_MS } from "~/signing/lib/document-config";
import { createSigningDocument } from "~/signing/lib/document.server";

export const handle = coreHandle("agreements");

export const meta: Route.MetaFunction = () => [{ title: "Agreements · Core · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return redirect("/");

  const termFilter = await resolveTermFilter(request);
  const overview = await getAgreementsOverview({
    termId: termFilter.termId ?? undefined,
  });
  const needsCore = (await isFeatureEnabled("core-term-forms", auth.user.sub, roles, request))
    ? await loadAgreementsNeedsCore()
    : null;
  return {
    ...overview,
    terms: termFilter.terms,
    selected: termFilter.selected,
    isAdmin: roles.isAdmin,
    needsCore,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  if (intent === "create") {
    const name = (formData.get("name") as string)?.trim();
    if (!name) return { error: "Name is required" };
    const gateScope = formData.get("gateScope") as SigningGateScope;
    const audience = formData.get("audience") as SigningAudience;
    const cadence = formData.get("cadence") as SigningCadence;
    const kind: SigningDocumentKind | null =
      formData.get("kind") === "PartnerContract" ? "PartnerContract" : null;

    const requestedFolder = (formData.get("folderPageId") as string | null) || null;
    const folderPageId =
      (await editableFolderInRoot(auth.user.sub, requestedFolder, "core", request)) ??
      (await resolveFilingFolder(singletonSlot("Core", "Agreements"), auth.user.sub)
        .then((r) => r.folderId)
        .catch(() => null));
    const doc = await createSigningDocument({
      name,
      gateScope: SCOPES.includes(gateScope) ? gateScope : "None",
      audience: AUDIENCES.includes(audience) ? audience : "Manual",
      cadence: CADENCES.includes(cadence) ? cadence : "Once",
      kind,
      folderPageId,
      actorId: auth.user.sub,
      request,
    });
    // Land on the Drive-namespaced route so the browser opens the agreement in
    // the Drive rather than the admin URL.
    return redirect(`/documents/agreement/${doc.id}`);
  }

  // Console: nudge a binding's outstanding signers. Reuses the same notify path
  // as activation (audience minus already-signed), throttled to ≤ once/24h.
  if (intent === "remind") {
    const bindingId = formData.get("bindingId") as string;
    const binding = await prisma.signingBinding.findUnique({
      where: { id: bindingId },
      select: {
        id: true,
        documentId: true,
        lastRemindedAt: true,
        rescindedAt: true,
        document: { select: { archivedAt: true } },
      },
    });
    if (!binding || binding.rescindedAt || binding.document.archivedAt) return { error: "Binding not found." };
    if (binding.lastRemindedAt && Date.now() - binding.lastRemindedAt.getTime() < REMIND_THROTTLE_MS) {
      return { error: "Already reminded in the last 24 hours." };
    }
    // force: a manual reminder re-nudges everyone still outstanding, bypassing
    // the "already notified this version" skip that the issue flow relies on.
    await notifySignRequest(bindingId, { force: true });
    await prisma.signingBinding.update({
      where: { id: bindingId },
      data: { lastRemindedAt: new Date() },
    });
    await logAuditEvent({
      action: "signing.remind",
      userId: auth.user.sub,
      targetId: binding.documentId,
      metadata: { bindingId },
      request,
    });
    return { ok: true };
  }

  // Console: one-click term rollover — put the latest published version in force
  // for the current scope. Shares activateVersion with the Drive detail action.
  if (intent === "activate") {
    const documentId = formData.get("documentId") as string;
    const versionId = formData.get("versionId") as string;
    // The console's focus term — issue for the selected term (may be upcoming).
    const termId = (formData.get("termId") as string) || undefined;
    const result = await activateVersion({
      documentId,
      versionId,
      userId: auth.user.sub,
      termId,
      request,
    });
    if ("error" in result) return { error: result.error };
    return { ok: true };
  }

  return null;
}

export default AgreementsConsole;

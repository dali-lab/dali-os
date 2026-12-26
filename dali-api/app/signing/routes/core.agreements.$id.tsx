// Core ▸ Agreements → detail. Author immutable versions (place fields +
// variables, incl. pre-signed admin-signature fields), publish a version, and
// put a published version in force (bind) — which records the configured staff
// counter-signatures — and track signatories.

import { redirect } from "react-router";
import type { Route } from "./+types/core.agreements.$id";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { getUserRoles, isCore, currentTerm } from "~/lib/roles";
import { nextTermCode } from "~/lib/terms.shared";
import { coreHandle } from "~/core/coreNav";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { activateVersion, publishVersion } from "~/signing/lib/activate.server";
import { rescindBinding } from "~/signing/lib/rescind.server";
import {
  configureSigningDocument,
  deleteDraftVersion,
  renameAgreement,
  saveSigningVersion,
  setSigningDocumentArchived,
} from "~/signing/lib/document.server";
import { fullName } from "~/lib/display";
import { computeRoster, makeAudienceRosterCache, type BindingRoster } from "~/signing/lib/roster.server";
import { SCOPES, AUDIENCES, CADENCES } from "~/signing/lib/document-config";
import type {
  SigningGateScope,
  SigningAudience,
  SigningCadence,
} from "~/generated/prisma/enums";
import { SigningDocumentDetail } from "~/signing/components/SigningDocumentDetail";
import { getCollabToken } from "~/lib/collab-token.server";
import { signingDraftName } from "~/collab/roomName";
import { readDocAsBlocks } from "~/collab/read";

export const handle = coreHandle(
  "agreements",
  (data) => (data as { document?: { name?: string } } | undefined)?.document?.name,
);

export const meta: Route.MetaFunction = ({ data }) => {
  const name = (data as { document?: { name?: string } } | undefined)?.document?.name;
  return [{ title: `${name || "Agreement"} · Core · DALI OS` }];
};

function parseRoles(raw: string | null): string[] {
  const roles = (raw ?? "")
    .split(",")
    .map((r) => r.trim().toLowerCase().replace(/[^a-z0-9_-]/g, ""))
    .filter(Boolean);
  return roles.length > 0 ? [...new Set(roles)] : ["member"];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return redirect("/");

  // /core/agreements/:id redirects to the Drive-namespaced route. Path-keyed:
  // this loader is also re-exported by documents.agreement.$id.tsx — only
  // redirect for core-path requests to avoid an infinite loop.
  const url = new URL(request.url);
  if (url.pathname.startsWith("/core/agreements/")) {
    return redirect(`/documents/agreement/${params.id}`);
  }

  const document = await prisma.signingDocument.findUnique({
    where: { id: params.id },
    include: {
      versions: {
        include: { createdBy: { select: { firstName: true, lastName: true } } },
        orderBy: { versionNumber: "desc" },
      },
      bindings: {
        include: {
          version: { select: { id: true, versionNumber: true } },
          term: { select: { code: true } },
          cycle: { select: { name: true } },
          signatures: {
            include: { signer: { select: { firstName: true, lastName: true } } },
            orderBy: { signedAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
  if (!document) throw new Response("Not found", { status: 404 });

  const rosterFor = makeAudienceRosterCache();
  const rosters: Record<string, BindingRoster> = Object.fromEntries(
    await Promise.all(
      document.bindings.map(async (b) => [
        b.id,
        computeRoster(
          await rosterFor(document.audience, b.termId ?? undefined, document.audienceGroupId),
          b,
        ),
      ]),
    ),
  );

  // Convert-on-read: pre-migration version bodies are legacy ProseMirror JSON;
  // the client (DocEditor) only ever sees block JSON. Never touches the DB row.
  const document_ = {
    ...document,
    versions: document.versions.map((v) => ({ ...v, body: ensureBlocks(v.body) })),
  };

  // Versions that already carry a member/admin signature are frozen even if
  // (defensively) still unpublished — the client uses this to gate Edit/Delete.
  const lockedVersionIds = [
    ...new Set(document.bindings.flatMap((b) => b.signatures.map((s) => s.versionId))),
  ];

  const me = await prisma.user.findUnique({
    where: { id: auth.user.sub },
    select: { firstName: true, lastName: true },
  });

  // Sample values for the author's preview + the "+ Variable" menu
  // hints. {{term}}/{{upcomingTerm}} default to the current term but the author
  // picks the preview term client-side (an agreement is issued for a chosen
  // term — often an upcoming one — and {{term}} resolves to THAT term at sign
  // time, not the current one), so we also ship the current term code for the
  // picker to build its options from.
  const termNow = await currentTerm(request);
  const variablePreview: Record<string, string> = {
    term: termNow?.code ?? "",
    upcomingTerm: termNow?.code ? nextTermCode(termNow.code) : "",
    today: new Date().toLocaleDateString("en-US", {
      timeZone: "America/New_York",
      year: "numeric",
      month: "long",
      day: "numeric",
    }),
    memberName: "Jane Member",
    supervisorName: "DALI Staff",
    menteeName: "Jordan Rivera",
  };

  const pendingRecipients =
    (
      await rosterFor(
        document.audience,
        document.cadence === "PerTerm" ? termNow?.id : undefined,
        document.audienceGroupId,
      )
    )
      ?.map((p) => fullName(p))
      .sort() ?? null;

  const collabToken = await getCollabToken(request);
  const collabRoomName = signingDraftName(params.id!);
  const collabUserName =
    [me?.firstName, me?.lastName].filter(Boolean).join(" ") || "Core";

  return {
    document: document_,
    isAdmin: roles.isAdmin,
    rosters,
    lockedVersionIds,
    variablePreview,
    pendingRecipients,
    currentTermCode: termNow?.code ?? "",
    activateScopeKey: document.cadence === "PerTerm" ? `term:${termNow?.id}` : "app",
    collabToken,
    collabRoomName,
    collabUserName,
    currentUserId: auth.user.sub,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const formData = await request.formData();
  const intent = formData.get("intent") as string;
  // Post-action redirects go to the Drive URL — the canonical agreement surface.
  const back = `/documents/agreement/${params.id}${new URL(request.url).search}`;

  if (intent === "save-version") {
    // Snapshot the working draft from the collab room. If the room has never
    // been written (brand-new document, no CollabDocument row yet), fall back
    // to a form-posted body for backward-compat with any in-flight request.
    const roomName = signingDraftName(params.id!);
    const roomBlocks = await readDocAsBlocks(roomName);
    let body: unknown;
    if (roomBlocks.length > 0) {
      body = roomBlocks;
    } else {
      // Fallback: room empty or not yet persisted — honour the form-posted body.
      const bodyRaw = formData.get("body") as string | null;
      try {
        body = bodyRaw ? JSON.parse(bodyRaw) : [];
      } catch {
        body = [];
      }
      body = ensureBlocks(body);
    }
    const roles = parseRoles(formData.get("roles") as string | null);
    // Update-in-place when the newest version is still an editable draft
    // (unpublished + unsigned) so repeated saves don't stack junk versions;
    // otherwise append a fresh version. Publishing (or a signature) freezes a
    // version, and the next save then starts a new draft.
    await saveSigningVersion({
      documentId: params.id!,
      body,
      roles,
      actorId: auth.user.sub,
      request,
    });
    return redirect(back);
  }

  if (intent === "delete-version") {
    // Drafts (unpublished, unsigned, not in force) are disposable — deleting
    // them lets an author clear junk versions. Frozen versions are protected.
    const versionId = formData.get("versionId") as string;
    const result = await deleteDraftVersion({
      documentId: params.id!,
      versionId,
      actorId: auth.user.sub,
      request,
    });
    if ("error" in result) {
      return {
        error:
          result.error === "not-found"
            ? "Version not found."
            : "This version is published or in use and can't be deleted.",
      };
    }
    return redirect(back);
  }

  if (intent === "publish") {
    const result = await publishVersion({
      documentId: params.id!,
      versionId: formData.get("versionId") as string,
      userId: auth.user.sub,
      request,
    });
    if ("error" in result) return { error: result.error };
    return redirect(back);
  }

  if (intent === "rename") {
    const result = await renameAgreement({
      documentId: params.id!,
      name: (formData.get("name") as string | null) ?? "",
      userId: auth.user.sub,
      request,
    });
    if ("error" in result) return { error: result.error };
    return redirect(back);
  }

  if (intent === "update") {
    // Edit the config facets — gate scope / audience / cadence. The create
    // form sets these once; this is the only post-create editor for them.
    // Validated against the shared allowlists; unknown/absent values are skipped.
    const gateScope = formData.get("gateScope") as SigningGateScope;
    const audience = formData.get("audience") as SigningAudience;
    const cadence = formData.get("cadence") as SigningCadence;
    const data: {
      gateScope?: SigningGateScope;
      audience?: SigningAudience;
      cadence?: SigningCadence;
      audienceGroupId?: string | null;
      requiresMenteeCountersign?: boolean;
      kind?: "PartnerContract" | null;
    } = {};
    const kindValue = formData.get("kind");
    if (kindValue === "PartnerContract") data.kind = "PartnerContract";
    else if (kindValue === "General") data.kind = null;
    if (SCOPES.includes(gateScope)) data.gateScope = gateScope;
    if (AUDIENCES.includes(audience)) data.audience = audience;
    if (CADENCES.includes(cadence)) data.cadence = cadence;
    // Mentee-countersign opt-in (a toggle in the Settings box).
    const countersign = formData.get("requiresMenteeCountersign");
    if (countersign !== null) {
      data.requiresMenteeCountersign = countersign === "true" || countersign === "on";
    }
    // Group targeting: an explicit groupId pins a fixed group; its absence (the
    // one-click "Active this term" pill) means the binding's term group. Any
    // non-Group audience clears the stored group so it can't linger.
    if (data.audience === "Group") {
      const groupId = (formData.get("audienceGroupId") as string | null)?.trim();
      data.audienceGroupId = groupId ? groupId : null;
    } else if (data.audience !== undefined) {
      data.audienceGroupId = null;
    }
    if (Object.keys(data).length === 0) return { error: "No valid changes to save." };
    await configureSigningDocument({ documentId: params.id!, data, actorId: auth.user.sub, request });
    return redirect(back);
  }

  if (intent === "activate") {
    const versionId = formData.get("versionId") as string;
    const result = await activateVersion({
      documentId: params.id!,
      versionId,
      userId: auth.user.sub,
      note: formData.get("note") as string | null,
      request,
    });
    if ("error" in result) return { error: result.error };
    return redirect(back);
  }

  if (intent === "rescind") {
    const result = await rescindBinding({
      documentId: params.id!,
      bindingId: formData.get("bindingId") as string,
      note: formData.get("note") as string | null,
      userId: auth.user.sub,
      request,
    });
    if ("error" in result) return { error: result.error };
    return redirect(back);
  }

  if (intent === "archive") {
    await setSigningDocumentArchived({ documentId: params.id!, archived: true, actorId: auth.user.sub, request });
    return redirect("/drive?scope=core&type=agreement");
  }

  return null;
}

export default SigningDocumentDetail;

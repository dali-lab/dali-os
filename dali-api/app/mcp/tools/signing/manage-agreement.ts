// MCP tool: manage_agreement — Core-only faceted tool for authoring and
// activating signing documents. Actions mirror the admin route intents:
// create · rename · publish · activate · update. Activation records the
// pre-signed admin-signature counter-signatures placed in the body; update
// edits the config facets (gate scope / audience / cadence).

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { logAuditEvent } from "~/lib/audit";
import { activateVersion, publishVersion } from "~/signing/lib/activate.server";
import { renameAgreement, uniqueAgreementSlug } from "~/signing/lib/document.server";
import { SCOPES, AUDIENCES, CADENCES } from "~/signing/lib/document-config";
import { resolveFilingFolder, singletonSlot } from "~/drive/lib/drive-receivers.server";
import {
  requireForAction,
  McpNotFoundError,
  McpForbiddenError,
  McpInvalidError,
  type McpTool,
  type McpCtx,
} from "../../registry";
import type {
  SigningGateScope,
  SigningAudience,
  SigningCadence,
} from "~/generated/prisma/enums";

// ─── Tool definition ──────────────────────────────────────────────────────────

export const MANAGE_AGREEMENT_TOOL = {
  name: "manage_agreement",
  description:
    "Core-only. Create, rename, publish, activate, update, delete_version, or archive a signing document/agreement. Actions: create · rename · publish · activate · update · delete_version · archive. Putting a version in force (activate) records the pre-signed admin-signature counter-signatures placed in the body. Update edits the config facets (gate scope / audience / cadence). delete_version removes an unpublished/unsigned draft version. archive toggles the archivedAt timestamp on the document. Reminders go through remind_agreement_signers.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "rename", "publish", "activate", "update", "delete_version", "archive"],
      },
      documentId: {
        type: "string",
        description: "Required for rename, publish, activate, update.",
      },
      versionId: {
        type: "string",
        description: "Required for publish, activate.",
      },
      name: {
        type: "string",
        description: "Document name. Required for create; used by rename.",
      },
      gateScope: {
        type: "string",
        enum: ["None", "App", "HiringCycle"],
        description: "Gate scope. Set on create (defaults to None) or update.",
      },
      audience: {
        type: "string",
        enum: ["Manual", "NewMembers", "Members", "Mentors", "HiringParticipants", "Group"],
        description:
          "Target audience. NewMembers = this cycle's General/Fellowship hires; Members = returning active members (not new); Mentors = all mentors; Group = a user group (see audienceGroupId). Set on create (defaults to Manual) or update.",
      },
      audienceGroupId: {
        type: "string",
        description:
          "Only for audience=Group. A GroupDefinition id to target a fixed group; omit (or pass empty) to target the binding's term group — everyone active/staffed that term, so a per-term agreement auto-rolls each term. Ignored for other audiences (cleared).",
      },
      cadence: {
        type: "string",
        enum: ["Once", "PerTerm", "PerCycle"],
        description: "Signing cadence. Set on create (defaults to Once) or update.",
      },
      termId: {
        type: "string",
        description: "Optional for activate on a per-term agreement: the term to issue it for, such as an upcoming term. Defaults to the current term.",
      },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:admin" as const,
};

type Args = {
  action: string;
  documentId?: string;
  versionId?: string;
  name?: string;
  gateScope?: string;
  audience?: string;
  audienceGroupId?: string;
  cadence?: string;
  termId?: string;
};

// Group targeting for a create/update: an explicit id pins a fixed group; its
// absence under audience=Group means the binding's term group; any other
// audience clears it. Returns undefined to leave the column untouched.
function resolveAudienceGroupId(
  audience: SigningAudience | undefined,
  audienceGroupId: string | undefined,
): string | null | undefined {
  if (audience === undefined) return undefined;
  if (audience !== "Group") return null;
  const id = audienceGroupId?.trim();
  return id ? id : null;
}

export async function runManageAgreement(ctx: McpCtx, args: Args) {
  // All actions are Core-only.
  if (!(await isCore(ctx.user.id))) {
    throw new McpForbiddenError("Core only");
  }

  requireForAction(args.action, args, {
    create: ["name"],
    rename: ["documentId", "name"],
    publish: ["documentId", "versionId"],
    activate: ["documentId", "versionId"],
    update: ["documentId"],
    delete_version: ["documentId", "versionId"],
    archive: ["documentId"],
  });

  // ─── create ──────────────────────────────────────────────────────────────

  if (args.action === "create") {
    const name = args.name!.trim();
    if (!name) throw new McpInvalidError("Name is required.");
    const gateScope = args.gateScope as SigningGateScope;
    const audience = args.audience as SigningAudience;
    const cadence = args.cadence as SigningCadence;

    const resolvedAudience = AUDIENCES.includes(audience) ? audience : "Manual";
    const folderPageId = await resolveFilingFolder(singletonSlot("Core", "Agreements"), ctx.user.id)
      .then((r) => r.folderId)
      .catch(() => null);
    const doc = await prisma.signingDocument.create({
      data: {
        name,
        slug: await uniqueAgreementSlug(name),
        gateScope: SCOPES.includes(gateScope) ? gateScope : "None",
        audience: resolvedAudience,
        audienceGroupId: resolveAudienceGroupId(resolvedAudience, args.audienceGroupId) ?? null,
        cadence: CADENCES.includes(cadence) ? cadence : "Once",
        folderPageId,
      },
      select: { id: true },
    });
    return { documentId: doc.id };
  }

  // ─── rename ───────────────────────────────────────────────────────────────

  if (args.action === "rename") {
    const result = await renameAgreement({
      documentId: args.documentId!,
      name: args.name!,
      userId: ctx.user.id,
      request: ctx.request,
    });
    if ("error" in result) throw new McpInvalidError(result.error);
    return { ok: true };
  }

  // ─── publish ──────────────────────────────────────────────────────────────

  if (args.action === "publish") {
    const result = await publishVersion({
      documentId: args.documentId!,
      versionId: args.versionId!,
      userId: ctx.user.id,
      request: ctx.request,
    });
    if ("error" in result) throw new McpNotFoundError(result.error);
    return { ok: true };
  }

  // ─── activate ─────────────────────────────────────────────────────────────

  if (args.action === "activate") {
    const result = await activateVersion({
      documentId: args.documentId!,
      versionId: args.versionId!,
      userId: ctx.user.id,
      termId: args.termId,
      request: ctx.request,
    });
    if ("error" in result) {
      if (result.error === "Version not found.") throw new McpNotFoundError(result.error);
      throw new McpInvalidError(result.error);
    }
    return { ok: true, bindingId: result.bindingId };
  }

  // ─── update ───────────────────────────────────────────────────────────────

  if (args.action === "update") {
    const data: {
      gateScope?: SigningGateScope;
      audience?: SigningAudience;
      cadence?: SigningCadence;
      audienceGroupId?: string | null;
    } = {};
    if (args.gateScope !== undefined) {
      if (!SCOPES.includes(args.gateScope as SigningGateScope)) throw new McpInvalidError("Invalid gateScope.");
      data.gateScope = args.gateScope as SigningGateScope;
    }
    if (args.audience !== undefined) {
      if (!AUDIENCES.includes(args.audience as SigningAudience)) throw new McpInvalidError("Invalid audience.");
      data.audience = args.audience as SigningAudience;
      // Keep the target group coherent with the new audience (pin / term group /
      // clear). Only when audience itself is being set.
      data.audienceGroupId = resolveAudienceGroupId(data.audience, args.audienceGroupId);
    }
    if (args.cadence !== undefined) {
      if (!CADENCES.includes(args.cadence as SigningCadence)) throw new McpInvalidError("Invalid cadence.");
      data.cadence = args.cadence as SigningCadence;
    }
    if (Object.keys(data).length === 0) {
      throw new McpInvalidError("Provide at least one of gateScope, audience, cadence to update.");
    }
    const doc = await prisma.signingDocument.findUnique({
      where: { id: args.documentId! },
      select: { id: true },
    });
    if (!doc) throw new McpNotFoundError("Document not found.");
    await prisma.signingDocument.update({ where: { id: args.documentId! }, data });
    await logAuditEvent({
      action: "signing.configure",
      userId: ctx.user.id,
      targetId: args.documentId!,
      metadata: data,
      request: ctx.request,
    });
    return { ok: true };
  }

  // ─── delete_version ───────────────────────────────────────────────────────

  if (args.action === "delete_version") {
    // Only drafts (unpublished, unsigned, not in force) may be deleted.
    const version = await prisma.signingDocumentVersion.findUnique({
      where: { id: args.versionId! },
      select: {
        documentId: true,
        publishedAt: true,
        _count: { select: { signatures: true, bindings: true } },
      },
    });
    if (!version || version.documentId !== args.documentId!) {
      throw new McpNotFoundError("Version not found.");
    }
    if (version.publishedAt || version._count.signatures > 0 || version._count.bindings > 0) {
      throw new McpInvalidError(
        "This version is published or in use and can't be deleted.",
      );
    }
    await prisma.signingDocumentVersion.delete({ where: { id: args.versionId! } });
    await logAuditEvent({
      action: "signing.version.delete",
      userId: ctx.user.id,
      targetId: args.documentId!,
      metadata: { versionId: args.versionId },
      request: ctx.request,
    });
    return { ok: true };
  }

  // ─── archive ──────────────────────────────────────────────────────────────

  if (args.action === "archive") {
    const doc = await prisma.signingDocument.findUnique({
      where: { id: args.documentId! },
      select: { id: true, archivedAt: true },
    });
    if (!doc) throw new McpNotFoundError("Document not found.");
    // Toggle: archive if active, unarchive if already archived.
    const newArchivedAt = doc.archivedAt ? null : new Date();
    await prisma.signingDocument.update({
      where: { id: args.documentId! },
      data: { archivedAt: newArchivedAt },
    });
    await logAuditEvent({
      action: newArchivedAt ? "signing.archive" : "signing.unarchive",
      userId: ctx.user.id,
      targetId: args.documentId!,
      metadata: {},
      request: ctx.request,
    });
    return { ok: true, archived: !!newArchivedAt };
  }

  // requireForAction handles unknown actions — this is unreachable.
  throw new McpInvalidError("Unknown action.");
}

export const MANAGE_AGREEMENT: McpTool = {
  def: MANAGE_AGREEMENT_TOOL,
  run: (ctx: McpCtx, args) => runManageAgreement(ctx, args as Args),
};

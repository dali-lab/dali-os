// MCP tool: manage_agreement — Core-only faceted tool for authoring and
// activating signing documents. Actions mirror the admin route intents:
// create · rename · publish · activate · update. Activation records the
// pre-signed admin-signature counter-signatures placed in the body; update
// edits the config facets (gate scope / audience / cadence).

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { activateVersion, publishVersion } from "~/signing/lib/activate.server";
import {
  configureSigningDocument,
  createSigningDocument,
  deleteDraftVersion,
  renameAgreement,
  setSigningDocumentArchived,
} from "~/signing/lib/document.server";
import { rescindBinding } from "~/signing/lib/rescind.server";
import { RESCIND_NOTE_MAX } from "~/signing/lib/closed";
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
    "Core-only. Create, rename, publish, activate, rescind, update, delete_version, or archive a signing document/agreement. Actions: create · rename · publish · activate · rescind · update · delete_version · archive. Putting a version in force (activate) records the pre-signed admin-signature counter-signatures placed in the body and sends sign requests; when it replaces an earlier version, people are told it was updated, with the optional note. rescind takes one binding out of force: it stops taking signatures and everyone who was asked to sign is told it was withdrawn, with the optional note. Update edits the config facets (gate scope / audience / cadence). delete_version removes an unpublished/unsigned draft version. archive toggles the archivedAt timestamp on the document. Reminders go through remind_agreement_signers.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "rename", "publish", "activate", "rescind", "update", "delete_version", "archive"],
      },
      documentId: {
        type: "string",
        description: "Required for rename, publish, activate, rescind, update.",
      },
      versionId: {
        type: "string",
        description: "Required for publish, activate.",
      },
      bindingId: {
        type: "string",
        description: "Required for rescind. A bindingId from list_agreements.",
      },
      note: {
        type: "string",
        maxLength: RESCIND_NOTE_MAX,
        description: "Optional for activate and rescind: the reason, shown to the people notified.",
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
  bindingId?: string;
  note?: string;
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
    rescind: ["documentId", "bindingId"],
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
    const doc = await createSigningDocument({
      name,
      gateScope: SCOPES.includes(gateScope) ? gateScope : "None",
      audience: resolvedAudience,
      audienceGroupId: resolveAudienceGroupId(resolvedAudience, args.audienceGroupId) ?? null,
      cadence: CADENCES.includes(cadence) ? cadence : "Once",
      folderPageId,
      actorId: ctx.user.id,
      request: ctx.request,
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
      note: args.note,
      request: ctx.request,
    });
    if ("error" in result) {
      if (result.error === "Version not found.") throw new McpNotFoundError(result.error);
      throw new McpInvalidError(result.error);
    }
    return { ok: true, bindingId: result.bindingId };
  }

  // ─── rescind ──────────────────────────────────────────────────────────────

  if (args.action === "rescind") {
    const result = await rescindBinding({
      documentId: args.documentId!,
      bindingId: args.bindingId!,
      note: args.note,
      userId: ctx.user.id,
      request: ctx.request,
    });
    if ("error" in result) {
      if (result.error === "Agreement not found.") throw new McpNotFoundError(result.error);
      throw new McpInvalidError(result.error);
    }
    return result;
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
    await configureSigningDocument({ documentId: args.documentId!, data, actorId: ctx.user.id, request: ctx.request });
    return { ok: true };
  }

  // ─── delete_version ───────────────────────────────────────────────────────

  if (args.action === "delete_version") {
    const result = await deleteDraftVersion({
      documentId: args.documentId!,
      versionId: args.versionId!,
      actorId: ctx.user.id,
      request: ctx.request,
    });
    if ("error" in result) {
      if (result.error === "not-found") throw new McpNotFoundError("Version not found.");
      throw new McpInvalidError("This version is published or in use and can't be deleted.");
    }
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
    await setSigningDocumentArchived({
      documentId: args.documentId!,
      archived: !!newArchivedAt,
      actorId: ctx.user.id,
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

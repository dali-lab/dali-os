// MCP tool: manage_partner_member — invite, add, revoke, update, move,
// set-primary, or remove partner members. Scope: mcp:write. Gated to isCore.
//
// Actions:
//   invite        — send an invite to email for orgId.
//   add           — add an existing PartnerContact (contactId) to orgId directly
//                   (no email round trip).
//   revoke_invite — revoke a pending invite by inviteId within orgId.
//   set_role      — update the role label for a PartnerMembership.
//   set_primary   — set a PartnerMembership as orgId's primary contact.
//   move          — move a member to a different org (targetOrgId).
//   remove        — end a member's active membership.
//
// Arg change: `partnerUserId` renamed to `membershipId` (PartnerMembership.id).
//   The old name `partnerUserId` is also accepted for backwards compatibility.

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import {
  addPartnerMember,
  movePartnerMember,
  removePartnerMember,
  setPartnerMemberRole,
  updatePartnerOrg,
} from "~/partners/lib/partner-org-records.server";
import {
  createPartnerInvite,
  revokePartnerInvite,
} from "~/partners/lib/invites.server";
import {
  McpForbiddenError,
  McpNotFoundError,
  McpInvalidError,
  requireForAction,
} from "../../registry";

export const MANAGE_PARTNER_MEMBER_TOOL = {
  name: "manage_partner_member",
  description:
    "Manage partner organization members. Action 'invite' sends an email invite. Action 'add' adds an existing contact (contactId) directly, no email. Action 'revoke_invite' cancels a pending invite. Action 'set_role' updates the display role label. Action 'set_primary' makes a membership the org's primary contact. Action 'move' moves a member to a different org. Action 'remove' ends a member's active membership. Requires Core access.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["invite", "add", "revoke_invite", "set_role", "set_primary", "move", "remove"],
        description: "What to do.",
      },
      orgId: { type: "string", description: "Partner org id." },
      contactId: {
        type: "string",
        description: "Required for add (PartnerContact.id).",
      },
      membershipId: {
        type: "string",
        description:
          "Required for set_role, set_primary, move, and remove (PartnerMembership.id). Alias: partnerUserId (deprecated).",
      },
      // TODO(partner-crm): remove partnerUserId from schema once all callers migrate to membershipId.
      partnerUserId: {
        type: "string",
        description: "Deprecated alias for membershipId.",
      },
      inviteId: {
        type: "string",
        description: "Required for revoke_invite (PartnerInvite.id).",
      },
      email: { type: "string", description: "Required for invite." },
      displayRole: { type: "string", description: "Optional display role label." },
      targetOrgId: {
        type: "string",
        description: "Required for move: destination org id.",
      },
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export async function runManagePartnerMember(
  callerId: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  if (!(await isCore(callerId))) {
    throw new McpForbiddenError("Only Core members can manage partner organization members");
  }

  const action = input.action as string;

  requireForAction(action, input, {
    invite: ["orgId", "email"],
    add: ["orgId", "contactId"],
    revoke_invite: ["orgId", "inviteId"],
    // Accept either membershipId or the legacy partnerUserId alias.
    set_role: ["orgId"],
    set_primary: ["orgId"],
    move: ["orgId", "targetOrgId"],
    remove: ["orgId"],
  });

  const orgId = input.orgId as string;

  // Resolve membership id from either the new or legacy arg name.
  const resolveMembershipId = (): string => {
    const id = (input.membershipId ?? input.partnerUserId) as string | undefined;
    if (!id) throw new McpInvalidError("membershipId is required for this action");
    return id;
  };

  // ── invite ────────────────────────────────────────────────────────────────
  if (action === "invite") {
    const result = await createPartnerInvite({
      partnerOrgId: orgId,
      email: input.email as string,
      displayRole: (input.displayRole as string | undefined) || null,
      invitedByUserId: callerId,
    });
    if ("error" in result) throw new McpInvalidError(result.error);
    return { ok: true };
  }

  // ── add ───────────────────────────────────────────────────────────────────
  if (action === "add") {
    const contactId = input.contactId as string;
    const contact = await prisma.partnerContact.findUnique({
      where: { id: contactId },
      select: { id: true },
    });
    if (!contact) throw new McpNotFoundError(`Partner contact ${contactId} not found`);
    await addPartnerMember(orgId, contactId, { actorUserId: callerId });
    return { ok: true };
  }

  // ── revoke_invite ─────────────────────────────────────────────────────────
  if (action === "revoke_invite") {
    const result = await revokePartnerInvite({
      inviteId: input.inviteId as string,
      partnerOrgId: orgId,
      actorUserId: callerId,
    });
    if ("error" in result) throw new McpInvalidError(result.error);
    return { ok: true };
  }

  // ── set_role ──────────────────────────────────────────────────────────────
  if (action === "set_role") {
    const membershipId = resolveMembershipId();
    const role = (input.displayRole as string | undefined)?.trim() || null;
    if (!(await setPartnerMemberRole({ orgId, membershipId, role }, { actorUserId: callerId }))) {
      throw new McpNotFoundError("Member not found in this organization");
    }
    return { ok: true };
  }

  // ── set_primary ───────────────────────────────────────────────────────────
  if (action === "set_primary") {
    const membershipId = resolveMembershipId();
    const member = await prisma.partnerMembership.findFirst({
      where: { id: membershipId, orgId, endedAt: null },
      select: { id: true },
    });
    if (!member) throw new McpNotFoundError("Member not found in this organization");
    await updatePartnerOrg(orgId, { primaryContactId: membershipId }, { actorUserId: callerId });
    return { ok: true };
  }

  // ── move ──────────────────────────────────────────────────────────────────
  if (action === "move") {
    const membershipId = resolveMembershipId();
    const targetOrgId = input.targetOrgId as string;
    const result = await movePartnerMember({ orgId, membershipId, targetOrgId }, { actorUserId: callerId });
    if ("error" in result) {
      if (result.error === "same-org") throw new McpInvalidError("That member is already in this organization");
      if (result.error === "target-not-found") throw new McpNotFoundError(`Target organization ${targetOrgId} not found`);
      throw new McpNotFoundError("Member not found in this organization");
    }
    return { ok: true };
  }

  // ── remove ────────────────────────────────────────────────────────────────
  const membershipId = resolveMembershipId();
  if (!(await removePartnerMember({ orgId, membershipId }, { actorUserId: callerId }))) {
    throw new McpNotFoundError("Member not found in this organization");
  }
  return { ok: true };
}

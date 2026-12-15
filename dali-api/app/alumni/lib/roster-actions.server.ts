import {
  INVITE_CHUNK_SIZE,
  normalizeBatchName,
  previewInviteBatch,
  resolveInviteTemplate,
  sendInviteChunk,
  sendNewLinks,
  setAlumniBatch,
} from "./alumni-invite-batch.server";

export const ROSTER_ACTION_MAX_IDS = 5000;

export type RosterActionResult = { status: number; body: Record<string, unknown> };

const fail = (status: number, error: string): RosterActionResult => ({ status, body: { error } });

function parseIds(raw: unknown, max: number): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > max) return null;
  if (!raw.every((v) => typeof v === "string" && v.length > 0)) return null;
  return [...new Set(raw as string[])];
}

export async function handleRosterAction(input: unknown): Promise<RosterActionResult> {
  if (!input || typeof input !== "object") return fail(400, "Invalid request");
  const body = input as Record<string, unknown>;

  switch (body.intent) {
    case "preview":
    case "send": {
      const isSend = body.intent === "send";
      const userIds = parseIds(body.userIds, isSend ? INVITE_CHUNK_SIZE : ROSTER_ACTION_MAX_IDS);
      if (!userIds) return fail(400, isSend ? `Choose up to ${INVITE_CHUNK_SIZE} alumni per request` : "Choose at least one alum");
      const batch = normalizeBatchName(body.batch);
      if (!batch) return fail(400, "Name the batch");
      const templateKey = resolveInviteTemplate(body.templateKey);
      if (!templateKey) return fail(400, "That template does not carry an invite link");
      const includeDartmouthOnly = body.includeDartmouthOnly === true;
      const args = { userIds, batch, includeDartmouthOnly, templateKey };
      return { status: 200, body: isSend ? await sendInviteChunk(args) : await previewInviteBatch(args) };
    }
    case "newLinks": {
      const userIds = parseIds(body.userIds, ROSTER_ACTION_MAX_IDS);
      if (!userIds) return fail(400, "Choose at least one alum");
      return { status: 200, body: await sendNewLinks(userIds) };
    }
    case "setBatch": {
      const userIds = parseIds(body.userIds, ROSTER_ACTION_MAX_IDS);
      if (!userIds) return fail(400, "Choose at least one alum");
      const batch = normalizeBatchName(body.batch);
      if (!batch) return fail(400, "Name the batch");
      return { status: 200, body: { updated: await setAlumniBatch(userIds, batch) } };
    }
    default:
      return fail(400, "Unknown action");
  }
}

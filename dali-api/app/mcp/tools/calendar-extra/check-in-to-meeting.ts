import { selfCheckIn } from "~/calendar/lib/attendance-write.server";
import { McpNotFoundError, McpInvalidError, McpForbiddenError } from "../../registry";

type Input = { meetingId: string };

export async function runCheckInToMeeting(userId: string, input: Input) {
  const result = await selfCheckIn(input.meetingId, userId);
  if (result.kind === "not_found") throw new McpNotFoundError("Meeting not found");
  if (result.kind === "closed") throw new McpForbiddenError("Check-in window has closed");
  if (result.kind === "invalid") throw new McpInvalidError(result.error);
  return { ok: true };
}

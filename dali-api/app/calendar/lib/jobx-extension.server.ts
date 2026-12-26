import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

/** Records the first time a member's JobX extension reads their hours. Never throws. */
export async function recordExtensionConnected(userId: string, request: Request): Promise<void> {
  // Opening the export URL in a tab is a navigation; the extension always uses fetch.
  if (request.headers.get("Sec-Fetch-Mode") === "navigate") return;
  try {
    const seen = await prisma.event.findFirst({
      where: { type: "timesheet.extension.connected", entityType: "User", entityId: userId },
      select: { id: true },
    });
    if (seen) return;
    await withEvents((tx) =>
      emit(tx, {
        type: "timesheet.extension.connected",
        entityId: userId,
        actor: memberActor(userId),
        data: { userId },
        request,
      }),
    );
  } catch (err) {
    console.error("recording the JobX extension connection failed", err);
  }
}

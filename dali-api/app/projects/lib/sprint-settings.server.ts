import { prisma } from "~/lib/db.server";
import type { SprintAnchor } from "~/generated/prisma/enums";
import { resnapProjectTasks } from "./task-sprint.server";

export class SprintSettingsError extends Error {
  constructor(
    message: string,
    public status: 400 | 404,
  ) {
    super(message);
    this.name = "SprintSettingsError";
  }
}

export type SprintSettingsInput = {
  anchor: unknown;
  weekday?: unknown;
  meetingId?: unknown;
};

const SETTABLE_ANCHORS = ["Monday", "Weekday", "Meeting", "None"] as const satisfies readonly SprintAnchor[];
type SettableAnchor = (typeof SETTABLE_ANCHORS)[number];

export type SprintSettings = {
  anchor: SettableAnchor;
  weekday: number | null;
  meetingId: string | null;
};

export async function updateSprintSettings(
  projectId: string,
  input: SprintSettingsInput,
): Promise<SprintSettings & { resnapped: number }> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, kind: true } });
  if (!project) throw new SprintSettingsError("Project not found", 404);

  const anchor = input.anchor;
  if (typeof anchor !== "string" || !(SETTABLE_ANCHORS as readonly string[]).includes(anchor)) {
    throw new SprintSettingsError("Choose when a new sprint starts", 400);
  }

  let weekday: number | null = null;
  let meetingId: string | null = null;
  if (anchor === "Weekday") {
    const w = input.weekday;
    if (typeof w !== "number" || !Number.isInteger(w) || w < 0 || w > 6) {
      throw new SprintSettingsError("Choose a weekday", 400);
    }
    weekday = w;
  }
  if (anchor === "Meeting") {
    if (typeof input.meetingId !== "string" || !input.meetingId) {
      throw new SprintSettingsError("Choose a meeting", 400);
    }
    const meeting = await prisma.scheduledMeeting.findUnique({
      where: { id: input.meetingId },
      select: { id: true, projectId: true, recurrenceRule: true, isCoreMeeting: true },
    });
    const scoped = project.kind === "CoreBoard" ? meeting?.isCoreMeeting : meeting?.projectId === projectId;
    if (!meeting || !scoped) {
      throw new SprintSettingsError("That meeting does not belong to this board", 400);
    }
    if (!meeting.recurrenceRule) {
      throw new SprintSettingsError("Choose a recurring meeting", 400);
    }
    meetingId = meeting.id;
  }

  await prisma.project.update({
    where: { id: projectId },
    data: { sprintAnchor: anchor as SettableAnchor, sprintWeekday: weekday, sprintMeetingId: meetingId },
  });
  const { resnapped } = await resnapProjectTasks(projectId);
  return { anchor: anchor as SettableAnchor, weekday, meetingId, resnapped };
}

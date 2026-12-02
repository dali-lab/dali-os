import { loadMeetingDates } from "~/projects/lib/sprint-boundaries.server";
import {
  boardSprints,
  type SprintAnchorKind,
  type TermSprints,
} from "~/lib/board-sprints.shared";
import { utcDayMs } from "~/lib/lab-weeks.shared";

export const BOARD_KINDS = ["Standard", "CoreBoard"] as const;

export const BOARD_GRID_SELECT = {
  id: true,
  name: true,
  slackChannelId: true,
  sprintAnchor: true,
  sprintWeekday: true,
  sprintMeetingId: true,
  projectTerms: { select: { term: { select: { id: true, startDate: true, endDate: true } } } },
} as const;

export type BoardGridRow = {
  id: string;
  sprintAnchor: SprintAnchorKind;
  sprintWeekday: number | null;
  sprintMeetingId: string | null;
  projectTerms: { term: { id: string; startDate: Date; endDate: Date } }[];
};

export async function boardTermSprints(board: BoardGridRow): Promise<TermSprints[]> {
  const terms = [...board.projectTerms]
    .map((pt) => pt.term)
    .sort((a, b) => a.startDate.getTime() - b.startDate.getTime());
  const out: TermSprints[] = [];
  for (const term of terms) {
    const startMs = term.startDate.getTime();
    const endMs = term.endDate.getTime();
    const meetingDates =
      board.sprintAnchor === "Meeting" && board.sprintMeetingId
        ? await loadMeetingDates(board.sprintMeetingId, utcDayMs(startMs), utcDayMs(endMs))
        : [];
    out.push({
      id: term.id,
      startMs,
      endMs,
      runs: true,
      sprints: boardSprints(
        { startMs, endMs },
        { anchor: board.sprintAnchor, weekday: board.sprintWeekday, meetingDates },
      ),
    });
  }
  return out;
}

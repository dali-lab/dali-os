import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/calendar/lib/attendance-access.server", () => ({ getAttendanceCaps: vi.fn(), isP3MentorOnProject: vi.fn() }));
vi.mock("~/calendar/lib/attendance-panel.server", () => ({ loadAttendancePanel: vi.fn() }));
vi.mock("~/calendar/lib/meeting-roster.server", () => ({ ensureOccurrenceRoster: vi.fn(), resolveMeetingOccurrence: vi.fn() }));
vi.mock("~/wallet/lib/wallet-token.server", () => ({ walletTokensConfigured: vi.fn(() => true) }));

import { isP3MentorOnProject } from "~/calendar/lib/attendance-access.server";
import { promptRankFor } from "~/calendar/lib/attendance-prompt.server";

const caps = (over: Partial<{ canMark: boolean; isOrganizer: boolean; isCoreOrAdmin: boolean }> = {}) => ({
  canMark: true,
  canSeeTimes: false,
  isCoreOrAdmin: false,
  isOrganizer: false,
  ...over,
});

beforeEach(() => vi.mocked(isP3MentorOnProject).mockReset());

describe("promptRankFor", () => {
  it("ranks the organizer first without checking mentorship", async () => {
    expect(await promptRankFor("u", { organizerId: "u", projectId: "p" }, caps({ isOrganizer: true }))).toBe("organizer");
    expect(isP3MentorOnProject).not.toHaveBeenCalled();
  });

  it("ranks a P3 mentor on the meeting's project second", async () => {
    vi.mocked(isP3MentorOnProject).mockResolvedValue(true);
    expect(await promptRankFor("u", { organizerId: "o", projectId: "p" }, caps())).toBe("mentor");
  });

  it("ranks Core and other project members last, and has no rank for someone who can't mark", async () => {
    vi.mocked(isP3MentorOnProject).mockResolvedValue(false);
    expect(await promptRankFor("u", { organizerId: "o", projectId: "p" }, caps({ isCoreOrAdmin: true }))).toBe("marker");
    expect(await promptRankFor("u", { organizerId: "o", projectId: null }, caps({ isCoreOrAdmin: true }))).toBe("marker");
    expect(await promptRankFor("u", { organizerId: "o", projectId: "p" }, caps({ canMark: false }))).toBeNull();
  });
});

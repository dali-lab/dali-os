import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/ai.server", () => ({
  generateShortText: vi.fn(async () => null),
  resolveAiProvider: vi.fn(() => "anthropic"),
  stripJsonFences: (t: string) => t,
}));
vi.mock("~/lib/ai-usage.server", () => ({ recordTokenUsage: vi.fn() }));
vi.mock("~/lib/ai-quota.server", () => ({ claimAiQuota: vi.fn(async () => ({ ok: true, day: new Date(0) })) }));
vi.mock("~/calendar/lib/meeting-recording.server", () => ({
  storedLines: vi.fn(() => [{ text: "hi" }]),
  formatRecordingTranscript: vi.fn(async () => "Ada: hi"),
}));
vi.mock("~/calendar/lib/meeting-known-terms.server", () => ({
  knownTermsForPrompt: vi.fn(),
  resolveKnownTerms: vi.fn(),
  projectForRecording: vi.fn(async () => null),
}));

import { prisma } from "~/lib/db.server";
import { generateShortText } from "~/lib/ai.server";
import { generateAndVerifyEnhancePlan, resolveMeetingEnhanceContext } from "../meeting-notes-enhance.server";

const EVENING = new Date("2026-12-17T01:30:00.000Z");
const rec = {
  id: "rec1",
  userId: "u1",
  documentName: "doc:p1:body",
  scheduledMeetingId: null,
  occurrenceStart: EVENING,
  createdAt: EVENING,
  lines: [],
  speakers: {},
  notes: null,
};

beforeEach(() => {
  vi.mocked(prisma.user.findUnique).mockResolvedValue(null as never);
  vi.mocked(prisma.interview.findUnique).mockResolvedValue({ startTime: EVENING, assignments: [] } as never);
});

describe("the date the notes model is told", () => {
  it("is the evening meeting's own day in Eastern time", async () => {
    expect((await resolveMeetingEnhanceContext(rec as never)).occurrenceDate).toBe("2026-12-16");
  });

  it("is the evening interview's own day in Eastern time", async () => {
    await generateAndVerifyEnhancePlan({
      rec: { ...rec, documentName: "interview:i1:notes" } as never,
      blocks: [],
      untouchedTemplate: false,
      userId: "u1",
    });
    expect(vi.mocked(generateShortText).mock.calls[0]![0].prompt).toContain("Interview date: 2026-12-16");
  });
});

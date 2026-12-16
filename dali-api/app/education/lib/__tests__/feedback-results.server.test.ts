import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { listFeedbackResults } from "../feedback.server";

const m = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const V1 = {
  versionNumber: 1,
  questions: [
    { key: "liked", type: "checkbox", required: false, data: { label: "What worked", options: ["Pace", "Slides", "Demos"] } },
    { key: "old", type: "text", required: false, data: { label: "Removed question" } },
    { key: "brk", type: "pageBreak", required: false, data: { label: "Page 2" } },
  ],
};
const V2 = {
  versionNumber: 2,
  questions: [
    { key: "liked", type: "checkbox", required: false, data: { label: "What worked well", options: ["Pace", "Slides", "Demos"] } },
    { key: "rating", type: "scale", required: false, data: { label: "Rating" } },
  ],
};

function submission(id: string, formVersion: typeof V1, answers: Record<string, unknown>) {
  return { id, answers, formVersion, user: { firstName: "Ada", lastName: "Example" } };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.educationFormBinding.findUnique.mockResolvedValue({ form: { id: "f1", name: "Feedback" } });
  m.educationAttendance.count.mockResolvedValue(4);
  m.formSubmission.findMany.mockResolvedValue([
    submission("s1", V1, { liked: ["Pace", "Slides"], old: "Loved it" }),
    submission("s2", V2, { liked: ["Pace"], rating: "4" }),
    submission("s3", V2, { liked: ["Pace", "Demos"], rating: "5" }),
  ]);
});

const run = (includeIdentities = false) =>
  listFeedbackResults({ offeringId: "o1", slot: "session-feedback", sessionId: "se1", includeIdentities });

describe("listFeedbackResults", () => {
  it("counts a checkbox per option, not per combination of options", async () => {
    const results = (await run())!;
    const liked = results.summary.questions.find((q) => q.key === "liked");
    expect(liked).toMatchObject({ kind: "choice", label: "What worked well" });
    const bars = (liked as { bars: { label: string; count: number }[] }).bars;
    expect(Object.fromEntries(bars.map((b) => [b.label, b.count]))).toEqual({ Pace: 3, Slides: 1, Demos: 1 });
  });

  it("summarizes the union of versions without layout blocks and keeps the newest label", async () => {
    const results = (await run())!;
    expect(results.summary.questions.map((q) => [q.key, q.label])).toEqual([
      ["liked", "What worked well"],
      ["rating", "Rating"],
      ["old", "Removed question"],
    ]);
  });

  it("gives each response rows from its own version", async () => {
    const results = (await run())!;
    const byId = Object.fromEntries(results.submissions.map((s) => [s.id, s.rows]));
    expect(byId.s1.map((r) => [r.key, r.label, r.value])).toEqual([
      ["liked", "What worked", "Pace, Slides"],
      ["old", "Removed question", "Loved it"],
    ]);
    expect(byId.s2.map((r) => r.label)).toEqual(["What worked well", "Rating"]);
  });

  it("hides identities unless asked and reports the response rate inputs", async () => {
    const anonymous = (await run())!;
    expect(anonymous.submissions.every((s) => s.submitterName === null)).toBe(true);
    expect(anonymous).toMatchObject({ responded: 3, eligible: 4 });
    const identified = (await run(true))!;
    expect(identified.submissions.every((s) => s.submitterName === "Ada Example")).toBe(true);
  });

  it("returns null when no form is bound", async () => {
    m.educationFormBinding.findUnique.mockResolvedValue(null);
    expect(await run()).toBeNull();
  });
});

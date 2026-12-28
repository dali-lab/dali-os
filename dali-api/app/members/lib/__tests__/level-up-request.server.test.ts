import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    staffingCycle: { findUnique: vi.fn() },
    formSubmission: { findUnique: vi.fn() },
  },
}));
vi.mock("~/projects/lib/form-slots", () => ({ getSlotBinding: vi.fn() }));
vi.mock("~/projects/lib/level-up-targets.server", () => ({ resolveTargetPromotions: vi.fn() }));
vi.mock("~/projects/lib/submission-view.server", () => ({ buildSubmissionView: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getSlotBinding } from "~/projects/lib/form-slots";
import { resolveTargetPromotions } from "~/projects/lib/level-up-targets.server";
import { buildSubmissionView } from "~/projects/lib/submission-view.server";
import { loadLevelUpRequest } from "../level-up-request.server";

const db = prisma as unknown as {
  staffingCycle: { findUnique: ReturnType<typeof vi.fn> };
  formSubmission: { findUnique: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  db.staffingCycle.findUnique.mockResolvedValue({ id: "c1" });
  vi.mocked(getSlotBinding).mockResolvedValue({ formId: "f1" } as never);
  db.formSubmission.findUnique.mockResolvedValue({ createdAt: new Date("2026-11-12T15:00:00Z") });
  vi.mocked(resolveTargetPromotions).mockResolvedValue(
    new Map([["u1", { domainId: "d2", domainName: "Engineering", targetLevel: "P3", alreadyPromoted: false }]]),
  );
});

describe("loadLevelUpRequest", () => {
  it("returns the submission date and the form's answers, not the builtin fields", async () => {
    vi.mocked(buildSubmissionView).mockResolvedValue({
      rows: [
        {
          submissionId: "s1",
          detailFields: [
            { key: "q:a", label: "What have you shipped?", value: "Calendar sync", source: "question", mapped: true },
            { key: "builtin:submitter", label: "Submitter", value: "Mira Chen", source: "builtin", mapped: true },
          ],
        },
      ],
    } as never);
    expect(await loadLevelUpRequest("u1", "t1")).toEqual({
      submittedAt: "2026-11-12T15:00:00.000Z",
      answers: [{ label: "What have you shipped?", value: "Calendar sync" }],
      target: { domainId: "d2", level: "P3" },
    });
    expect(resolveTargetPromotions).toHaveBeenCalledWith(["u1"], ["c1"], { formId: "f1" });
    expect(buildSubmissionView).toHaveBeenCalledWith({ cycleIds: ["c1"], slot: "level-up", formId: "f1", userId: "u1" });
  });

  it("has no target when the answers don't name a domain and level", async () => {
    vi.mocked(buildSubmissionView).mockResolvedValue({ rows: [{ submissionId: "s1", detailFields: [] }] } as never);
    vi.mocked(resolveTargetPromotions).mockResolvedValue(new Map([["u1", null]]));
    expect((await loadLevelUpRequest("u1", "t1"))?.target).toBeNull();
  });

  it("returns null when the term has no staffing cycle, no level-up form, or no submission", async () => {
    db.staffingCycle.findUnique.mockResolvedValueOnce(null);
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();

    vi.mocked(getSlotBinding).mockResolvedValueOnce(null as never);
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();

    vi.mocked(buildSubmissionView).mockResolvedValueOnce({ rows: [] } as never);
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  term: { findUnique: vi.fn() },
  formSubmission: { findFirst: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/projects/lib/form-slots", () => ({ getSlotBinding: vi.fn() }));
vi.mock("~/projects/lib/submission-view.server", () => ({ buildSubmissionView: vi.fn() }));
vi.mock("~/projects/lib/level-up-targets.server", () => ({ resolveTargetPromotions: vi.fn() }));

import { getSlotBinding } from "~/projects/lib/form-slots";
import { resolveTargetPromotions } from "~/projects/lib/level-up-targets.server";
import { buildSubmissionView } from "~/projects/lib/submission-view.server";
import { loadLevelUpRequest } from "../level-up-request.server";

const target = (over = {}) =>
  new Map([["u1", { domainId: "eng", domainName: "Engineering", targetLevel: "P2", alreadyPromoted: false, ...over }]]) as never;

beforeEach(() => {
  vi.clearAllMocks();
  prisma.term.findUnique.mockResolvedValue({ sortKey: 20264 });
  prisma.formSubmission.findFirst.mockResolvedValue({ staffingCycleId: "c1", createdAt: new Date("2026-11-12T15:00:00Z"), reviewedAt: null });
  vi.mocked(getSlotBinding).mockResolvedValue({ formId: "f1" } as never);
  vi.mocked(resolveTargetPromotions).mockResolvedValue(target());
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
});

describe("loadLevelUpRequest", () => {
  it("returns what was asked for and the form's answers, not the builtin fields", async () => {
    expect(await loadLevelUpRequest("u1", "t1")).toEqual({
      submittedAt: "2026-11-12T15:00:00.000Z",
      domainId: "eng",
      targetLevel: "P2",
      answers: [{ label: "What have you shipped?", value: "Calendar sync" }],
    });
    expect(buildSubmissionView).toHaveBeenCalledWith({ cycleIds: ["c1"], slot: "level-up", formId: "f1", userId: "u1" });
  });

  it("looks at this term's round and later ones, since next term's form opens during this term", async () => {
    await loadLevelUpRequest("u1", "t1");
    expect(prisma.formSubmission.findFirst.mock.calls[0][0].where).toEqual({
      userId: "u1",
      slot: "level-up",
      staffingCycle: { term: { sortKey: { gte: 20264 } } },
    });
  });

  it("still returns the answers when the form's columns aren't matched to a domain and level", async () => {
    vi.mocked(resolveTargetPromotions).mockResolvedValue(new Map());
    expect(await loadLevelUpRequest("u1", "t1")).toMatchObject({ domainId: null, targetLevel: null, answers: [{ value: "Calendar sync" }] });
  });

  it("returns nothing without a request, or once Core reviewed it or gave the level", async () => {
    vi.mocked(resolveTargetPromotions).mockResolvedValueOnce(target({ alreadyPromoted: true }));
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();
    prisma.formSubmission.findFirst.mockResolvedValueOnce({ staffingCycleId: "c1", createdAt: new Date(), reviewedAt: new Date() });
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();
    prisma.formSubmission.findFirst.mockResolvedValueOnce(null);
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();
    prisma.term.findUnique.mockResolvedValueOnce(null);
    expect(await loadLevelUpRequest("u1", "t1")).toBeNull();
  });
});

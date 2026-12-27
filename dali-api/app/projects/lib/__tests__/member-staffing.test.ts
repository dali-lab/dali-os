import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { formSubmission: { findFirst: vi.fn() } } }));
vi.mock("~/projects/lib/submission-view.server", () => ({ buildSubmissionView: vi.fn() }));
vi.mock("~/projects/lib/term-forms.server", () => ({ listOpenSlotForms: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { listMemberStaffingForms } from "~/projects/lib/member-staffing.server";
import { buildSubmissionView } from "~/projects/lib/submission-view.server";
import { listOpenSlotForms } from "~/projects/lib/term-forms.server";

const mockPrisma = prisma as unknown as { formSubmission: { findFirst: ReturnType<typeof vi.fn> } };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("listMemberStaffingForms", () => {
  it("lists what Core's rows have open, with the close date and the member's own submission", async () => {
    vi.mocked(listOpenSlotForms).mockResolvedValue([
      { slot: "project-bids", slotLabel: "Project Bids", formName: "Bids 27W", publicToken: "tok-b", closesAt: "2026-12-13T00:00:00.000Z", cycleId: "cyc-27w" },
      { slot: "level-up", slotLabel: "Level Up", formName: "Level up", publicToken: "tok-l", closesAt: null, cycleId: "cyc-27w" },
    ]);
    mockPrisma.formSubmission.findFirst.mockImplementation(async ({ where }: any) =>
      where.slot === "project-bids" ? { createdAt: new Date("2026-12-03T10:00:00Z") } : null,
    );

    const out = await listMemberStaffingForms("ada");

    expect(out).toEqual([
      {
        slot: "project-bids",
        slotLabel: "Project Bids",
        formName: "Bids 27W",
        fillLink: "/forms/fill/tok-b",
        submitted: true,
        submittedAt: "2026-12-03T10:00:00.000Z",
        closesAt: "2026-12-13T00:00:00.000Z",
      },
      expect.objectContaining({ slot: "level-up", submitted: false, closesAt: null }),
    ]);
    expect(mockPrisma.formSubmission.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { staffingCycleId: "cyc-27w", slot: "project-bids", userId: "ada" } }),
    );
  });

  it("sends the member's own answers only when asked for them", async () => {
    vi.mocked(listOpenSlotForms).mockResolvedValue([
      { slot: "project-bids", slotLabel: "Project Bids", formName: "Bids", publicToken: "b", closesAt: null, cycleId: "c1" },
      { slot: "level-up", slotLabel: "Level Up", formName: "Level up", publicToken: "l", closesAt: null, cycleId: "c1" },
    ]);
    mockPrisma.formSubmission.findFirst.mockImplementation(async ({ where }: any) =>
      where.slot === "project-bids" ? { createdAt: new Date("2026-12-03T10:00:00Z"), formId: "f1" } : null,
    );
    vi.mocked(buildSubmissionView).mockResolvedValue({
      rows: [{ detailFields: [{ label: "First choice", value: "DALI OS", source: "question" }, { label: "Submitter", value: "Ada", source: "builtin" }] }],
    } as never);

    expect((await listMemberStaffingForms("ada"))[0]).not.toHaveProperty("response");
    expect(buildSubmissionView).not.toHaveBeenCalled();

    const [bids, levelUp] = await listMemberStaffingForms("ada", { withResponses: true });
    expect(bids.response).toEqual({ answers: [{ label: "First choice", value: "DALI OS" }], detailHref: "/core/term-forms/project-bids" });
    expect(levelUp).not.toHaveProperty("response");
    expect(buildSubmissionView).toHaveBeenCalledExactlyOnceWith({ cycleIds: ["c1"], slot: "project-bids", formId: "f1", userId: "ada" });
  });

  it("is empty when nothing is open", async () => {
    vi.mocked(listOpenSlotForms).mockResolvedValue([]);
    expect(await listMemberStaffingForms("ada")).toEqual([]);
  });
});

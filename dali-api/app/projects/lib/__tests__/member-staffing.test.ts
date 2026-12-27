import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { formSubmission: { findFirst: vi.fn() } } }));
vi.mock("~/projects/lib/term-forms.server", () => ({ listOpenSlotForms: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { listMemberStaffingForms } from "~/projects/lib/member-staffing.server";
import { listOpenSlotForms } from "~/projects/lib/term-forms.server";

const mockPrisma = prisma as unknown as { formSubmission: { findFirst: ReturnType<typeof vi.fn> } };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("listMemberStaffingForms", () => {
  it("lists what Core's rows have open, with the close date and the member's own submission", async () => {
    vi.mocked(listOpenSlotForms).mockResolvedValue([
      { slot: "project-bids", slotLabel: "Project Bids", formName: "Bids 27W", formId: "f-bids", publicToken: "tok-b", closesAt: "2026-12-13T00:00:00.000Z", cycleId: "cyc-27w" },
      { slot: "level-up", slotLabel: "Level Up", formName: "Level up", formId: "f-level", publicToken: "tok-l", closesAt: null, cycleId: "cyc-27w" },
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

  it("is empty when nothing is open", async () => {
    vi.mocked(listOpenSlotForms).mockResolvedValue([]);
    expect(await listMemberStaffingForms("ada")).toEqual([]);
  });
});

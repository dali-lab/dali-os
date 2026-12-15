import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureSwitchedOn: vi.fn().mockResolvedValue(false) }));
vi.mock("~/projects/lib/term-forms.server", () => ({ listOpenSlotForms: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { listMemberStaffingForms } from "~/projects/lib/member-staffing.server";
import { isFeatureSwitchedOn } from "~/lib/feature-flags.server";
import { listOpenSlotForms } from "~/projects/lib/term-forms.server";

const mockPrisma = prisma as unknown as {
  staffingCycleFormBinding: { findFirst: ReturnType<typeof vi.fn> };
  formSubmission: { findFirst: ReturnType<typeof vi.fn> };
  term: { findFirst: ReturnType<typeof vi.fn> };
};
const mockCurrentTerm = currentTerm as unknown as ReturnType<typeof vi.fn>;

function bindingRow(opts: {
  cycleId?: string;
  name?: string;
  publicToken?: string | null;
}) {
  return {
    staffingCycleId: opts.cycleId ?? "cycle-1",
    form: {
      name: opts.name ?? "Intent Form",
      publicToken: opts.publicToken === undefined ? "tok" : opts.publicToken,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).staffingCycleFormBinding = { findFirst: vi.fn() };
  (mockPrisma as any).formSubmission = { findFirst: vi.fn() };
  (mockPrisma as any).term = { findFirst: vi.fn().mockResolvedValue({ id: "t27w" }) };
  mockCurrentTerm.mockResolvedValue({ id: "t26f", sortKey: 20264 });
});

describe("listMemberStaffingForms", () => {
  it("returns [] when no slot has a published, fillable binding", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    expect(await listMemberStaffingForms("u1")).toEqual([]);
    expect(mockPrisma.formSubmission.findFirst).not.toHaveBeenCalled();
  });

  it("published+bound slot with no submission → submitted false", async () => {
    // Only intent-to-work bound; the other two slots resolve to null.
    mockPrisma.staffingCycleFormBinding.findFirst.mockImplementation(
      ({ where }: any) =>
        where.slot === "intent-to-work" ? bindingRow({}) : null,
    );
    mockPrisma.formSubmission.findFirst.mockResolvedValue(null);

    const out = await listMemberStaffingForms("u1");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      slot: "intent-to-work",
      slotLabel: "Intent to Work",
      formName: "Intent Form",
      fillLink: "/forms/fill/tok",
      submitted: false,
      submittedAt: null,
    });
  });

  it("a submission → submitted true with ISO submittedAt", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockImplementation(
      ({ where }: any) =>
        where.slot === "intent-to-work" ? bindingRow({}) : null,
    );
    mockPrisma.formSubmission.findFirst.mockResolvedValue({
      createdAt: new Date("2026-02-03T04:05:06.000Z"),
    });

    const out = await listMemberStaffingForms("u1");
    expect(out[0].submitted).toBe(true);
    expect(out[0].submittedAt).toBe("2026-02-03T04:05:06.000Z");
  });

  it("only considers published bindings whose form is fillable", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    await listMemberStaffingForms("u1");

    for (const call of mockPrisma.staffingCycleFormBinding.findFirst.mock.calls) {
      expect(call[0].where.form).toEqual({
        published: true,
        publicToken: { not: null },
      });
    }
  });

  it("omits a binding whose form has no public token", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockImplementation(
      ({ where }: any) =>
        where.slot === "project-bids"
          ? bindingRow({ publicToken: null })
          : null,
    );
    mockPrisma.formSubmission.findFirst.mockResolvedValue(null);

    expect(await listMemberStaffingForms("u1")).toEqual([]);
    expect(mockPrisma.formSubmission.findFirst).not.toHaveBeenCalled();
  });

  // The regression this function exists to avoid: bidding for term N+1 runs
  // during term N, so the round must come from the newest binding, never from
  // the calendar's current term.
  it("picks the newest binding, and counts submissions against ITS cycle", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockImplementation(
      ({ where }: any) =>
        where.slot === "project-bids"
          ? bindingRow({ cycleId: "cycle-26F", name: "Project Bids Form 26F" })
          : null,
    );
    mockPrisma.formSubmission.findFirst.mockResolvedValue({
      createdAt: new Date("2026-08-16T00:00:00.000Z"),
    });

    const out = await listMemberStaffingForms("u1");
    expect(out[0].formName).toBe("Project Bids Form 26F");
    expect(
      mockPrisma.staffingCycleFormBinding.findFirst,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ staffingCycle: { term: { sortKey: "desc" } } }, { updatedAt: "desc" }] }),
    );
    expect(mockPrisma.formSubmission.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ staffingCycleId: "cycle-26F" }),
      }),
    );
  });

  it("only reads bindings for the current term's round and the next one", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    const request = new Request("https://os.example/paperwork");
    await listMemberStaffingForms("u1", request);

    expect(mockCurrentTerm).toHaveBeenCalledWith(request);
    expect(mockPrisma.term.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sortKey: { gt: 20264 } }, orderBy: { sortKey: "asc" } }),
    );
    expect(mockPrisma.staffingCycleFormBinding.findFirst).toHaveBeenCalledTimes(3);
    for (const call of mockPrisma.staffingCycleFormBinding.findFirst.mock.calls) {
      expect(call[0].where.staffingCycle).toEqual({ termId: { in: ["t26f", "t27w"] } });
    }
  });

  it("uses only the current term's round when no later term exists", async () => {
    mockPrisma.term.findFirst.mockResolvedValue(null);
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    await listMemberStaffingForms("u1");
    for (const call of mockPrisma.staffingCycleFormBinding.findFirst.mock.calls) {
      expect(call[0].where.staffingCycle).toEqual({ termId: { in: ["t26f"] } });
    }
  });

  it("returns [] without reading bindings when there are no terms", async () => {
    mockCurrentTerm.mockResolvedValue(null);
    expect(await listMemberStaffingForms("u1")).toEqual([]);
    expect(mockPrisma.staffingCycleFormBinding.findFirst).not.toHaveBeenCalled();
  });

  it("scopes the submission lookup to the requesting user", async () => {
    mockPrisma.staffingCycleFormBinding.findFirst.mockImplementation(
      ({ where }: any) =>
        where.slot === "intent-to-work" ? bindingRow({}) : null,
    );
    mockPrisma.formSubmission.findFirst.mockResolvedValue(null);

    await listMemberStaffingForms("u-me");
    expect(mockPrisma.formSubmission.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: "u-me", slot: "intent-to-work" }),
      }),
    );
  });
});

describe("listMemberStaffingForms with Term forms on", () => {
  beforeEach(() => {
    vi.mocked(isFeatureSwitchedOn).mockResolvedValue(true);
  });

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
    expect(mockPrisma.staffingCycleFormBinding.findFirst).not.toHaveBeenCalled();
  });

  it("is empty when nothing is open", async () => {
    vi.mocked(listOpenSlotForms).mockResolvedValue([]);
    expect(await listMemberStaffingForms("ada")).toEqual([]);
  });
});

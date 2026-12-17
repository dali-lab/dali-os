import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({
  currentTerm: vi.fn(),
}));
vi.mock("~/lib/groups.server", () => ({
  resolveGroupMembers: vi.fn().mockResolvedValue([]),
}));
vi.mock("~/signing/lib/state.server", () => ({
  getSignerCohorts: vi.fn(),
}));
vi.mock("~/forms/lib/public-form", () => ({
  existingBoundSubmission: vi.fn(),
  formFillAccess: vi.fn(),
}));
// The gate asks which cycles the form is bound to; stubbed so this file keeps
// testing the audience logic and not the binding read (it shares the
// staffingCycleFormBinding.findMany mock with the gate's own query).
vi.mock("~/projects/lib/form-slots", () => ({
  boundSlotCycleIds: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { getBoundFormGateOutstanding } from "~/forms/lib/gate.server";
import { currentTerm } from "~/lib/roles";
import { getSignerCohorts } from "~/signing/lib/state.server";
import {
  existingBoundSubmission,
  formFillAccess,
} from "~/forms/lib/public-form";
import { boundSlotCycleIds } from "~/projects/lib/form-slots";
import { resolveGroupMembers } from "~/lib/groups.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockTerm = currentTerm as unknown as ReturnType<typeof vi.fn>;
const mockCohorts = getSignerCohorts as unknown as ReturnType<typeof vi.fn>;
const mockExisting = existingBoundSubmission as unknown as ReturnType<
  typeof vi.fn
>;
const mockAccess = formFillAccess as unknown as ReturnType<typeof vi.fn>;
const mockBoundCycles = boundSlotCycleIds as unknown as ReturnType<
  typeof vi.fn
>;

// Cohorts that land in the "Members" audience (staffed this term, not new).
const RETURNING_MEMBER = {
  isMember: true,
  isStaffedThisTerm: true,
  isNewStaffed: false,
  isMentor: false,
  isActiveThisTerm: true,
};

// A locked Intent to Work binding for the "Members" audience.
function membersBinding(overrides: Record<string, unknown> = {}) {
  return {
    slot: "intent-to-work",
    formId: "form-1",
    gateAudience: "Members",
    gateAudienceGroupId: null,
    form: {
      name: "Intent to Work",
      publicToken: "tok-1",
      audience: "Members",
      audienceGroupIds: [],
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockTerm.mockResolvedValue({ id: "term-1", sortKey: 1 });
  mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
    membersBinding(),
  ]);
  mockCohorts.mockResolvedValue(RETURNING_MEMBER);
  mockAccess.mockResolvedValue("ok");
  mockExisting.mockResolvedValue(null);
  mockBoundCycles.mockResolvedValue(["cyc-1"]);
});

describe("getBoundFormGateOutstanding", () => {
  it("returns the owed form for an in-audience member who hasn't filled it", async () => {
    const owed = await getBoundFormGateOutstanding("user-1");
    expect(owed).toEqual({
      token: "tok-1",
      slot: "intent-to-work",
      formName: "Intent to Work",
    });
    expect(mockExisting).toHaveBeenCalledWith(
      "user-1",
      ["cyc-1"],
      "intent-to-work",
    );
  });

  it("checks for a prior fill across every cycle the form is bound to", async () => {
    // A form bound to this term's cycle and a future one: a submission under
    // either settles the debt, so the gate must not re-gate on the other.
    mockBoundCycles.mockResolvedValue(["cyc-1", "cyc-2"]);
    await getBoundFormGateOutstanding("user-1");
    expect(mockBoundCycles).toHaveBeenCalledWith("form-1", "intent-to-work");
    expect(mockExisting).toHaveBeenCalledWith(
      "user-1",
      ["cyc-1", "cyc-2"],
      "intent-to-work",
    );
  });

  it("returns null when the member already filled it", async () => {
    mockExisting.mockResolvedValue({ id: "sub-0", createdAt: new Date() });
    expect(await getBoundFormGateOutstanding("user-1")).toBeNull();
  });

  it("returns null when the member is outside the gate audience", async () => {
    // Not staffed this term ⇒ not in the Members audience.
    mockCohorts.mockResolvedValue({
      ...RETURNING_MEMBER,
      isStaffedThisTerm: false,
      isActiveThisTerm: false,
    });
    expect(await getBoundFormGateOutstanding("user-1")).toBeNull();
    // In-audience check fails before we ever look for a submission.
    expect(mockExisting).not.toHaveBeenCalled();
  });

  it("does not gate a member who can't actually fill the form", async () => {
    // In the gate audience, but the form's own fill audience excludes them —
    // redirecting would dead-end on the access screen.
    mockAccess.mockResolvedValue("denied");
    expect(await getBoundFormGateOutstanding("user-1")).toBeNull();
    expect(mockExisting).not.toHaveBeenCalled();
  });

  it("reads the current term's gated bindings in one query, with no separate cycle lookup", async () => {
    await getBoundFormGateOutstanding("user-1");
    expect(mockPrisma.staffingCycleFormBinding.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          staffingCycle: { termId: "term-1" },
          gateAudience: { not: null },
          form: { published: true, publicToken: { not: null } },
        },
      }),
    );
  });

  it("returns null without reading bindings when there is no current term", async () => {
    mockTerm.mockResolvedValue(null);
    expect(await getBoundFormGateOutstanding("user-1")).toBeNull();
    expect(mockPrisma.staffingCycleFormBinding.findMany).not.toHaveBeenCalled();
  });

  it("looks up every gated group and the member's cohorts together", async () => {
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      membersBinding({ slot: "a", gateAudience: "Group", gateAudienceGroupId: "g1" }),
      membersBinding({ slot: "b", gateAudience: "Group", gateAudienceGroupId: "g2" }),
    ]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(resolveGroupMembers).mockImplementation(async (gid: string) => {
      await gate;
      return gid === "g2" ? ["user-1"] : [];
    });
    const pending = getBoundFormGateOutstanding("user-1");
    await new Promise((r) => setTimeout(r, 0));
    expect(resolveGroupMembers).toHaveBeenCalledTimes(2);
    expect(mockCohorts).toHaveBeenCalled();
    release();
    expect(await pending).toMatchObject({ slot: "b" });
  });

  it("returns null when nothing is gated", async () => {
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([]);
    expect(await getBoundFormGateOutstanding("user-1")).toBeNull();
    // No cohort resolution when there are no gated bindings.
    expect(mockCohorts).not.toHaveBeenCalled();
  });
});

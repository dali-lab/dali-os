import { describe, expect, it } from "vitest";
import { buildStaffingPlans, countAssignedByDomain, fundingLabel } from "~/projects/lib/staffing-plan";

const domainNames = new Map([
  ["ios", "iOS"],
  ["design", "Design"],
  ["pm", "PM"],
]);
const base = { roleRequests: [], domainNames, pis: [], deals: [], notes: [] };

describe("buildStaffingPlans", () => {
  it("sums spots per domain across levels, largest first, and totals the team size", () => {
    const plans = buildStaffingPlans({
      ...base,
      projectIds: ["p1"],
      roleRequests: [
        { projectId: "p1", domainId: "ios", slots: 1 },
        { projectId: "p1", domainId: "ios", slots: 2 },
        { projectId: "p1", domainId: "pm", slots: 1 },
        { projectId: "p1", domainId: "design", slots: 1 },
        { projectId: "p2", domainId: "ios", slots: 4 },
      ],
    });
    expect(plans.p1.spots).toEqual([
      { domainId: "ios", name: "iOS", slots: 3 },
      { domainId: "design", name: "Design", slots: 1 },
      { domainId: "pm", name: "PM", slots: 1 },
    ]);
    expect(plans.p1.total).toBe(5);
    expect(plans.p2).toBeUndefined();
  });

  it("drops zero spots and domains the board doesn't show, like system domains", () => {
    const plans = buildStaffingPlans({
      ...base,
      projectIds: ["p1"],
      roleRequests: [
        { projectId: "p1", domainId: "ios", slots: 0 },
        { projectId: "p1", domainId: "core", slots: 2 },
        { projectId: "p1", domainId: "pm", slots: 1 },
      ],
    });
    expect(plans.p1).toMatchObject({ spots: [{ domainId: "pm", slots: 1 }], total: 1 });
  });

  it("takes the newest partner deal that names the project, as the result or a renewal", () => {
    const plans = buildStaffingPlans({
      ...base,
      projectIds: ["p1", "p2"],
      deals: [
        { resultingProjectId: null, continuesProjectId: "p1", fundingType: "OTHER_PTAEO", feeCents: 1_200_000 },
        { resultingProjectId: "p1", continuesProjectId: null, fundingType: "DALI_GL", feeCents: 800_000 },
        { resultingProjectId: "p2", continuesProjectId: null, fundingType: null, feeCents: null },
      ],
    });
    expect(plans.p1.funding).toEqual({ type: "OTHER_PTAEO", feeCents: 1_200_000 });
    expect(plans.p2).toBeUndefined();
  });

  it("carries the PI and a trimmed note, and keeps a project with only those", () => {
    const plans = buildStaffingPlans({
      ...base,
      projectIds: ["p1", "p2"],
      pis: [{ projectId: "p1", name: "Ada Lovelace" }],
      notes: [
        { projectId: "p2", body: "  Needs a hardware lead  " },
        { projectId: "p1", body: "   " },
      ],
    });
    expect(plans.p1).toEqual({ spots: [], total: 0, pi: "Ada Lovelace", funding: null, note: null });
    expect(plans.p2.note).toBe("Needs a hardware lead");
  });
});

describe("countAssignedByDomain", () => {
  it("counts each person once per domain on the project", () => {
    const counts = countAssignedByDomain(
      [
        { userId: "a", projectId: "p1", domainId: "ios" },
        { userId: "a", projectId: "p1", domainId: "ios" },
        { userId: "b", projectId: "p1", domainId: "ios" },
        { userId: "b", projectId: "p1", domainId: "pm" },
        { userId: "c", projectId: "p2", domainId: "ios" },
      ],
      "p1",
    );
    expect(Object.fromEntries(counts)).toEqual({ ios: 2, pm: 1 });
  });
});

describe("fundingLabel", () => {
  it("joins the funding type and a whole-dollar fee, and shows whichever is set", () => {
    expect(fundingLabel({ type: "DALI_PTAEO", feeCents: 850_000 })).toBe("DALI PTAEO · $8,500");
    expect(fundingLabel({ type: null, feeCents: 500_050 })).toBe("$5,001");
    expect(fundingLabel({ type: "TRANSFER_GL", feeCents: null })).toBe("Transfer GL");
  });
});

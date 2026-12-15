import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/waitlist.server", () => ({ listActiveWaitlistEntries: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn() }));

import { mockedPrisma } from "~/test-utils/prisma";
import { listActiveWaitlistEntries } from "~/hiring/lib/waitlist.server";
import { resolvePhotoUrl } from "~/lib/photo";
import {
  listBoardWaitlist,
  nonMemberIds,
  possibleHireBlockers,
  possibleHireProblem,
} from "../staffing-waitlist.server";

const db = mockedPrisma();

function entry(over: Record<string, unknown> = {}) {
  return {
    domainApplicationId: "da1",
    decisionId: "dec1",
    rank: 2,
    waitlistedAt: new Date(),
    applicant: { userId: "u-ada", firstName: "Ada", lastName: "Lovelace", dartmouthEmail: "ada@example.edu", photoUrl: "ada.jpg" },
    domain: { id: "d1", name: "dev", displayName: "Development" },
    cycle: { id: "c1", name: "26F Students", applicants: "Students", status: "Completed" },
    startTermId: "t1",
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(resolvePhotoUrl).mockImplementation(async (key) => (key ? `https://cdn.test/${key}` : null));
  vi.mocked(listActiveWaitlistEntries).mockResolvedValue([entry()] as never);
  db.dALIMember.findMany.mockResolvedValue([]);
});

describe("listBoardWaitlist", () => {
  it("maps an entry to the board shape", async () => {
    expect(await listBoardWaitlist("t1")).toEqual([
      {
        domainApplicationId: "da1",
        userId: "u-ada",
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.edu",
        photoUrl: "https://cdn.test/ada.jpg",
        domainId: "d1",
        domainName: "Development",
        rank: 2,
        cycleName: "26F Students",
      },
    ]);
  });

  it("keeps only Students cycles with the matching start term", async () => {
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([
      entry({ domainApplicationId: "keep" }),
      entry({ domainApplicationId: "members", cycle: { id: "c2", name: "Members", applicants: "Members", status: "x" } }),
      entry({ domainApplicationId: "other-term", startTermId: "t2" }),
      entry({ domainApplicationId: "no-term", startTermId: null }),
    ] as never);
    const out = await listBoardWaitlist("t1");
    expect(out.map((e) => e.domainApplicationId)).toEqual(["keep"]);
  });

  it("falls back to the domain name and empty names", async () => {
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([
      entry({
        domain: { id: "d1", name: "dev", displayName: null },
        applicant: { userId: "u", firstName: null, lastName: null, dartmouthEmail: null },
      }),
    ] as never);
    const [e] = await listBoardWaitlist("t1");
    expect(e).toMatchObject({ domainName: "dev", firstName: "", lastName: "", email: null });
  });
});

describe("nonMemberIds", () => {
  it("skips the query for no ids", async () => {
    expect((await nonMemberIds([])).size).toBe(0);
    expect(db.dALIMember.findMany).not.toHaveBeenCalled();
  });

  it("returns ids without a DALIMember row", async () => {
    db.dALIMember.findMany.mockResolvedValue([{ userId: "a" }] as never);
    expect([...(await nonMemberIds(["a", "b"]))]).toEqual(["b"]);
  });
});

describe("possibleHireProblem", () => {
  const args = { userId: "u-ada", termId: "t1", domains: [{ domainId: "d1", level: "P1" as const }] };

  it("returns null for a member without reading the waitlist", async () => {
    db.dALIMember.findMany.mockResolvedValue([{ userId: "u-ada" }] as never);
    expect(await possibleHireProblem({ ...args, domains: [{ domainId: "zz", level: "P3" }] })).toBeNull();
    expect(listActiveWaitlistEntries).not.toHaveBeenCalled();
  });

  it("explains when a non-member is not on this term's waitlist", async () => {
    vi.mocked(listActiveWaitlistEntries).mockResolvedValue([entry({ applicant: { userId: "other", firstName: "A", lastName: "B", dartmouthEmail: null } })] as never);
    expect(await possibleHireProblem(args)).toBe("Only members and people on this term's waitlist can be staffed.");
  });

  it("rejects a domain they are not waitlisted for", async () => {
    expect(await possibleHireProblem({ ...args, domains: [{ domainId: "d9", level: "P1" }] })).toBe(
      "A possible hire can only be placed in a domain they're waitlisted for.",
    );
  });

  it("rejects any level other than P1", async () => {
    expect(await possibleHireProblem({ ...args, domains: [{ domainId: "d1", level: "P2" }] })).toBe(
      "A possible hire is placed at P1.",
    );
  });

  it("accepts a waitlisted domain at P1", async () => {
    expect(await possibleHireProblem(args)).toBeNull();
  });
});

describe("possibleHireBlockers", () => {
  it("names only the non-members staffed on the project", async () => {
    db.staffingAssignment.findMany.mockResolvedValue([{ userId: "m" }, { userId: "u-ada" }, { userId: "u-alan" }] as never);
    db.dALIMember.findMany.mockResolvedValue([{ userId: "m" }] as never);
    db.user.findMany.mockResolvedValue([
      { firstName: "Ada", lastName: "Lovelace" },
      { firstName: "Alan", lastName: "Turing" },
    ] as never);
    expect(await possibleHireBlockers("c1", "p1")).toEqual(["Ada Lovelace", "Alan Turing"]);
    expect(db.staffingAssignment.findMany).toHaveBeenCalledWith({
      where: { staffingCycleId: "c1", projectId: "p1", status: { in: ["Proposed", "Confirmed"] } },
      select: { userId: true },
      distinct: ["userId"],
    });
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ["u-ada", "u-alan"] } } }),
    );
  });

  it("returns nothing when everyone is a member", async () => {
    db.staffingAssignment.findMany.mockResolvedValue([{ userId: "m" }] as never);
    db.dALIMember.findMany.mockResolvedValue([{ userId: "m" }] as never);
    expect(await possibleHireBlockers("c1", "p1")).toEqual([]);
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});

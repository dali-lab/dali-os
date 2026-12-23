import { describe, it, expect, beforeEach, vi } from "vitest";

// Unit tests for {{menteeName}} resolution in resolveSigningVariablesForSigner.
// Prisma and currentTerm are mocked so the role-aware counterpart lookup + the
// natural-language name join are exercised in isolation. termCode is always
// passed so the currentTerm() branch is skipped.

const h = vi.hoisted(() => ({
  user: { firstName: "Morgan", lastName: "Mentor" } as
    | null
    | { firstName: string; lastName: string },
  mentees: [] as { mentee: { firstName: string; lastName: string } }[],
  mentors: [] as { mentorUserId: string }[],
  mentorSig: null as null | { signer: { firstName: string; lastName: string } },
  findSignature: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => h.user) },
    mentorshipPair: { 
      findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        "menteeUserId" in where ? h.mentors : h.mentees,
      ),
    },
    signingSignature: { findFirst: h.findSignature },
  },
}));

vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(async () => null) }));

import { resolveSigningVariablesForSigner } from "../variables.server";

describe("resolveSigningVariablesForSigner — menteeName", () => {
  beforeEach(() => {
    h.user = { firstName: "Morgan", lastName: "Mentor" };
    h.mentees = [];
    h.mentors = [];
    h.mentorSig = null;
    h.findSignature.mockReset().mockImplementation(async () => h.mentorSig);
  });

  it("leaves menteeName empty with no bound term", async () => {
    const v = await resolveSigningVariablesForSigner("u-mentor", {
      termCode: "26F",
      role: "member",
    });
    expect(v.menteeName).toBe("");
  });

  it("falls back to 'your mentee' for a mentor with no mentees this term", async () => {
    const v = await resolveSigningVariablesForSigner("u-mentor", {
      termCode: "26F",
      role: "member",
      termId: "t1",
    });
    expect(v.menteeName).toBe("your mentee");
  });

  it("falls back when every paired mentee's name is blank", async () => {
    h.mentees = [{ mentee: { firstName: "", lastName: "" } }];
    const v = await resolveSigningVariablesForSigner("u-mentor", {
      termCode: "26F",
      role: "member",
      termId: "t1",
    });
    expect(v.menteeName).toBe("your mentee");
  });

  it("names the two mentees a mentor mentors this term", async () => {
    h.mentees = [
      { mentee: { firstName: "Alex", lastName: "One" } },
      { mentee: { firstName: "Blair", lastName: "Two" } },
    ];
    const v = await resolveSigningVariablesForSigner("u-mentor", {
      termCode: "26F",
      role: "member",
      termId: "t1",
    });
    expect(v.menteeName).toBe("Alex One and Blair Two");
    expect(v.memberName).toBe("Morgan Mentor");
  });

  it("uses an Oxford join for three or more mentees", async () => {
    h.mentees = [
      { mentee: { firstName: "Alex", lastName: "One" } },
      { mentee: { firstName: "Blair", lastName: "Two" } },
      { mentee: { firstName: "Casey", lastName: "Three" } },
    ];
    const v = await resolveSigningVariablesForSigner("u-mentor", {
      termCode: "26F",
      role: "member",
      termId: "t1",
    });
    expect(v.menteeName).toBe("Alex One, Blair Two, and Casey Three");
  });

  it("resolves menteeName to the signer on a mentee's own copy", async () => {
    h.user = { firstName: "Sam", lastName: "Mentee" };
    const v = await resolveSigningVariablesForSigner("u-mentee", {
      termCode: "26F",
      role: "mentee",
      termId: "t1",
    });
    expect(v.menteeName).toBe("Sam Mentee");
  });

  describe("memberName on a mentee's copy", () => {
    const asMentee = () =>
      resolveSigningVariablesForSigner("u-mentee", {
        termCode: "26F",
        role: "mentee",
        termId: "t1",
        bindingId: "b1",
        versionId: "v1",
      });

    beforeEach(() => {
      h.user = { firstName: "Sam", lastName: "Mentee" };
    });

    it("names the mentor who signed first, not the mentee twice", async () => {
      h.mentors = [{ mentorUserId: "mA" }, { mentorUserId: "mB" }];
      h.mentorSig = { signer: { firstName: "Morgan", lastName: "Mentor" } };
      const v = await asMentee();
      expect(v.memberName).toBe("Morgan Mentor");
      expect(v.menteeName).toBe("Sam Mentee");
      expect(h.findSignature.mock.calls[0][0]).toMatchObject({
        where: { bindingId: "b1", versionId: "v1", roleKey: "member", signerUserId: { in: ["mA", "mB"] } },
        orderBy: { signedAt: "asc" },
      });
    });

    it("falls back to 'your mentor' when no mentor has signed or none is paired", async () => {
      h.mentors = [{ mentorUserId: "mA" }];
      expect((await asMentee()).memberName).toBe("your mentor");
      h.mentors = [];
      expect((await asMentee()).memberName).toBe("your mentor");
    });
  });
});

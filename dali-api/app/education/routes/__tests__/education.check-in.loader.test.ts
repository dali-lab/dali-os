import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    educationSession: { findUnique: vi.fn() },
    educationApplication: { findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}));
vi.mock("~/education/lib/session-checkin.server", () => ({ isSessionCheckInOpen: vi.fn(() => true) }));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { checkInBlockedReason, loader, meta } from "../education.check-in.$sessionId";

const session = {
  id: "s1",
  sequence: 2,
  title: "Critique",
  datetime: new Date("2026-12-20T20:00:00Z"),
  endsAt: null,
  location: null,
  checkInOpenAt: new Date(),
  offering: { id: "o1", title: "Design" },
};

const run = () =>
  loader({ request: new Request("http://x/education/check-in/s1"), params: { sessionId: "s1" } } as never) as Promise<any>;

function signedIn(type: string, application: { status: string; attendances?: { status: string }[] } | null) {
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type } } as never);
  vi.mocked(prisma.educationApplication.findFirst).mockResolvedValue(
    application ? ({ id: "a1", attendances: [], ...application } as never) : null,
  );
}

beforeEach(() => {
  vi.mocked(prisma.educationSession.findUnique).mockResolvedValue(session as never);
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ timeZone: null } as never);
});

describe("session check-in loader", () => {
  it("looks up the viewer's application in any status, not only approved", async () => {
    signedIn("dartmouth", { status: "Waitlisted" });
    await run();
    expect(vi.mocked(prisma.educationApplication.findFirst).mock.calls[0][0]).toMatchObject({
      where: { offeringId: "o1", applicantUserId: "u1" },
    });
    expect(vi.mocked(prisma.educationApplication.findFirst).mock.calls[0][0]?.where).not.toHaveProperty("status");
  });

  it("gives waitlisted and pending students their own reason", async () => {
    signedIn("dartmouth", { status: "Waitlisted" });
    expect((await run()).blocked).toMatch(/waitlist/);
    signedIn("dartmouth", { status: "Submitted" });
    expect((await run()).blocked).toMatch(/under review/);
  });

  it("lets an enrolled student check in and links back to their portal course", async () => {
    signedIn("dartmouth", { status: "Approved", attendances: [{ status: "Present" }] });
    const out = await run();
    expect(out.blocked).toBeNull();
    expect(out.alreadyPresent).toBe(true);
    expect(out.courseHref).toBe("/portal/education/o1/hub");
    expect(out.isMember).toBe(false);
  });

  it("links a member back to the member course, and the offering page when not enrolled", async () => {
    signedIn("member", null);
    const out = await run();
    expect(out.courseHref).toBe("/education/o1");
    expect(out.blocked).toMatch(/not enrolled/);
  });

  it("doesn't count attendance on an application that isn't approved", async () => {
    signedIn("dartmouth", { status: "Withdrawn", attendances: [{ status: "Present" }] });
    expect((await run()).alreadyPresent).toBe(false);
  });
});

describe("checkInBlockedReason", () => {
  it("only lets approved students through", () => {
    expect(checkInBlockedReason("Approved")).toBeNull();
    expect(checkInBlockedReason(null)).toMatch(/not enrolled/);
    expect(checkInBlockedReason("Rejected")).toMatch(/not enrolled/);
  });
});

describe("check-in page title", () => {
  it("doesn't say DALI OS to portal users", () => {
    const title = (isMember: boolean) =>
      (meta({ data: { isMember } } as never) as { title: string }[])[0].title;
    expect(title(false)).toBe("Session check-in · DALI");
    expect(title(true)).toBe("Session check-in · DALI OS");
  });
});

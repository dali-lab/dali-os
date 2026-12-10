import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isDomainLead: vi.fn(),
  isProjectMember: vi.fn(),
  isLabMember: vi.fn(),
  findMemberRecord: vi.fn(),
}));

import { findMemberRecord, isLabMember } from "~/lib/roles";
import {
  hasLabMemberRecord,
  isLabMemberSession,
  redirectToPortalUnlessLabMember,
  type AuthSuccess,
  type AuthType,
} from "~/lib/auth";

function auth(type: AuthType, sub = "u1"): AuthSuccess {
  return { ok: true, user: { sub, email: "u@example.com", type }, sessionId: "s1" };
}

const request = () => new Request("https://dali.test/members");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isLabMemberSession", () => {
  it("keys on the DALIMember row, not the auth type", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    expect(await isLabMemberSession(auth("dartmouth"), request())).toBe(true);
    expect(await isLabMemberSession(auth("partner"), request())).toBe(true);
    expect(await isLabMemberSession(auth("member"), request())).toBe(true);

    vi.mocked(isLabMember).mockResolvedValue(false);
    expect(await isLabMemberSession(auth("member"), request())).toBe(false);
    expect(await isLabMemberSession(auth("dartmouth"), request())).toBe(false);
  });

  it("passes the request through so the lookup is memoized per navigation", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    const req = request();
    await isLabMemberSession(auth("member", "u9"), req);
    expect(isLabMember).toHaveBeenCalledWith("u9", req);
  });
});

describe("redirectToPortalUnlessLabMember", () => {
  it("sends someone who isn't a lab member to /portal", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    const res = await redirectToPortalUnlessLabMember(auth("dartmouth"), request());
    expect(res?.status).toBe(302);
    expect(res?.headers.get("Location")).toBe("/portal");
  });

  it("returns null for a lab member regardless of type", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    expect(await redirectToPortalUnlessLabMember(auth("dartmouth"), request())).toBeNull();
    expect(await redirectToPortalUnlessLabMember(auth("member"), request())).toBeNull();
  });
});

describe("hasLabMemberRecord", () => {
  it("needs a DALIMember row even when the lab member check passes, as it does for a reading service account", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(findMemberRecord).mockResolvedValue(null);
    expect(await hasLabMemberRecord(auth("member", "svc"))).toBe(false);
    expect(findMemberRecord).toHaveBeenCalledWith("svc");
  });

  it("passes with a DALIMember row", async () => {
    vi.mocked(findMemberRecord).mockResolvedValue({ id: "m1" } as never);
    expect(await hasLabMemberRecord(auth("dartmouth"))).toBe(true);
  });
});

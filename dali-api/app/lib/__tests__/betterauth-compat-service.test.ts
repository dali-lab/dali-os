import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("~/lib/betterauth.server", async () => {
  const { getSessionApi } = await import("~/test-utils/betterauth");
  return { auth: { api: { getSession: getSessionApi(getSession) } } };
});

import { getBetterAuthUser, resolveBetterAuthAuth } from "~/lib/betterauth-compat.server";

const session = (isService?: boolean) => ({
  session: { id: "s1" },
  user: { id: "u1", daliEmail: "ada@example.edu", firstName: "Ada", lastName: "Lovelace", isService },
});

beforeEach(() => vi.resetAllMocks());

describe("service users have no sessions", () => {
  it("resolves an ordinary member's session", async () => {
    getSession.mockResolvedValue(session(false));
    const request = new Request("http://x/");
    expect(await resolveBetterAuthAuth(request)).toMatchObject({ sessionId: "s1", user: { sub: "u1" } });
    expect(await getBetterAuthUser(request)).toMatchObject({ sub: "u1" });
  });

  it("refuses a session whose user is a service user", async () => {
    getSession.mockResolvedValue(session(true));
    const request = new Request("http://x/");
    expect(await resolveBetterAuthAuth(request)).toBeNull();
    expect(await getBetterAuthUser(request)).toBeNull();
  });
});

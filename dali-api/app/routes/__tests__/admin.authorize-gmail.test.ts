import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isAdmin: vi.fn() }));
vi.mock("~/lib/app-env", () => ({ getApiBaseUrl: () => "http://api", APPLICATIONS_FROM_EMAIL: "applications@dali.dartmouth.edu" }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({ GMAIL_CLIENT_ID: "id" }) }));

import { requireAuth } from "~/lib/auth";
import { isAdmin } from "~/lib/roles";
import { loader } from "../admin.authorize-gmail";

const start = () => loader({ request: new Request("http://x/admin/authorize-gmail?purpose=General") });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "admin-1" } } as never);
  vi.mocked(isAdmin).mockResolvedValue(true);
});

describe("Gmail sender connect start", () => {
  it("sends a caller who is not an Admin home without starting OAuth", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    const res = await start();
    expect(res.headers.get("Location")).toBe("/");
    expect(res.headers.get("Set-Cookie")).toBeNull();
  });

  it("pins a fresh state to the signed-in Admin in an HttpOnly cookie", async () => {
    const first = await start();
    const second = await start();
    const state = new URL(first.headers.get("Location")!).searchParams.get("state")!;
    expect(state).toMatch(/^[0-9a-f]{32}\.General$/);
    expect(first.headers.get("Set-Cookie")).toContain(`__dali_gmail_oauth_state=${state}.admin-1; `);
    expect(first.headers.get("Set-Cookie")).toContain("HttpOnly");
    expect(new URL(second.headers.get("Location")!).searchParams.get("state")).not.toBe(state);
  });
});

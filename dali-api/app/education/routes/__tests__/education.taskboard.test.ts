import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({
  redirectToLogin: () => new Response(null, { status: 302, headers: { Location: "/login" } }),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ redirectNonMemberToPortalEducation: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({ isCurrentTermInstructor: vi.fn() }));
vi.mock("~/education/lib/taskboard/progress.server", () => ({ loadEducationProgress: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { redirectNonMemberToPortalEducation } from "~/education/lib/access.server";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { loadEducationProgress } from "~/education/lib/taskboard/progress.server";
import { loader, shouldRevalidate } from "../education.taskboard";

const asLoader = () =>
  (loader as unknown as (a: { request: Request }) => Promise<unknown>)({
    request: new Request("http://localhost/education/taskboard"),
  });
const location = (r: unknown) => (r as Response).headers.get("Location");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "me", type: "member", email: "ada@example.edu" } } as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true } as never);
  vi.mocked(redirectNonMemberToPortalEducation).mockResolvedValue(null as never);
  vi.mocked(isCurrentTermInstructor).mockResolvedValue(false);
  vi.mocked(loadEducationProgress).mockResolvedValue({ projectId: "edu", tasks: [] } as never);
});

describe("loader", () => {
  it("sends signed-out visitors to login", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(location(await asLoader())).toBe("/login");
    expect(loadEducationProgress).not.toHaveBeenCalled();
  });

  it("sends non-members to the portal", async () => {
    vi.mocked(redirectNonMemberToPortalEducation).mockResolvedValue(new Response(null, { status: 302, headers: { Location: "/portal" } }) as never);
    expect(location(await asLoader())).toBe("/portal");
    expect(loadEducationProgress).not.toHaveBeenCalled();
  });

  it("serves the shared board to Core with no feature flag involved", async () => {
    const data = (await asLoader()) as { projectId: string; currentUserId: string };
    expect(data.projectId).toBe("edu");
    expect(data.currentUserId).toBe("me");
  });

  it("serves the shared board to current-term instructors who are not Core", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect(((await asLoader()) as { projectId: string }).projectId).toBe("edu");
  });

  it("sends members who are neither Core nor current-term instructors back to Education", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as never);
    expect(location(await asLoader())).toBe("/education");
    expect(loadEducationProgress).not.toHaveBeenCalled();
  });

  it("sends members back to Education when the board has no data", async () => {
    vi.mocked(loadEducationProgress).mockResolvedValue(null);
    expect(location(await asLoader())).toBe("/education");
  });
});

describe("shouldRevalidate", () => {
  const run = (next: string, over: object = {}) =>
    shouldRevalidate({
      currentUrl: new URL("http://x/education/taskboard"),
      nextUrl: new URL(next),
      defaultShouldRevalidate: true,
      ...over,
    } as never);

  it("skips filter and open-task changes but not an explicit refresh", () => {
    expect(run("http://x/education/taskboard?owner=u1")).toBe(false);
    expect(run("http://x/education/taskboard?side=task:t1")).toBe(false);
    expect(run("http://x/education/taskboard")).toBe(true);
  });
});

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/activities.server", () => ({ getActivityForMember: vi.fn() }));
vi.mock("~/activities/mechanics/scavenger-hunt.server", () => ({ resolveSpotCode: vi.fn() }));

import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { getActivityForMember } from "~/lib/activities.server";
import { resolveSpotCode } from "~/activities/mechanics/scavenger-hunt.server";
import { loader } from "../api.activities.$id.spots.$spot";

const activity = { id: "a1", kind: "scavenger_hunt" };

function load(spot = "gallery-react") {
  return loader({
    request: new Request(`http://localhost/api/activities/a1/spots/${spot}`),
    params: { id: "a1", spot },
    context: {},
  } as never);
}

async function status(res: unknown) {
  return res instanceof Response ? res.status : 200;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(getUserRoles).mockResolvedValue({} as never);
  vi.mocked(getActivityForMember).mockResolvedValue({ activity, assigned: true, active: true, team: null } as never);
  vi.mocked(resolveSpotCode).mockResolvedValue("SMILE");
});

describe("GET /api/activities/:id/spots/:spot", () => {
  it("returns the code the member may see", async () => {
    expect(await load()).toEqual({ code: "SMILE" });
    expect(resolveSpotCode).toHaveBeenCalledWith(activity, "u1", "gallery-react");
  });

  it("returns null while the task isn't done", async () => {
    vi.mocked(resolveSpotCode).mockResolvedValue(null);
    expect(await load()).toEqual({ code: null });
  });

  it("401s a signed-out caller", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false } as never);
    expect(await status(await load())).toBe(401);
    expect(resolveSpotCode).not.toHaveBeenCalled();
  });

  it("403s an account that isn't a lab member", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    expect(await status(await load())).toBe(403);
    expect(getActivityForMember).not.toHaveBeenCalled();
    expect(resolveSpotCode).not.toHaveBeenCalled();
  });

  it("404s an unknown spot without looking up the activity", async () => {
    expect(await status(await load("not-a-spot"))).toBe(404);
    expect(getActivityForMember).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", null],
    ["not assigned", { activity, assigned: false, active: true, team: null }],
    ["ended", { activity, assigned: true, active: false, team: null }],
    ["not a hunt", { activity: { ...activity, kind: "theme" }, assigned: true, active: true, team: null }],
  ])("404s when the activity is %s", async (_label, found) => {
    vi.mocked(getActivityForMember).mockResolvedValue(found as never);
    expect(await status(await load())).toBe(404);
    expect(resolveSpotCode).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    term: { findMany: vi.fn() },
    activity: { findUnique: vi.fn() },
    activityEvent: { count: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn(() => new Response(null, { status: 302 })) }));
vi.mock("~/lib/groups.server", () => ({ listAllGroups: vi.fn() }));
vi.mock("~/lib/activities.server", () => ({
  cloneActivity: vi.fn(),
  createActivity: vi.fn(),
  deleteActivity: vi.fn(),
  listActivitiesForAdmin: vi.fn(),
  listActivityTeams: vi.fn(),
  resolveActivityRoster: vi.fn(),
  saveActivityTeams: vi.fn(),
  setActivityStatus: vi.fn(),
  updateActivity: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isAdmin, isCore } from "~/lib/roles";
import { listAllGroups } from "~/lib/groups.server";
import * as activities from "~/lib/activities.server";
import { loader as listLoader, handle as listHandle, action as listAction } from "~/admin/routes/admin.activities";
import { loader as detailLoader, handle as detailHandle, action as detailAction } from "~/admin/routes/admin.activities.$id";

const args = (params: Record<string, string> = {}) =>
  ({ request: new Request("http://x/admin/onboarding"), params, context: {} }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(prisma.term.findMany).mockResolvedValue([]);
  vi.mocked(activities.listActivitiesForAdmin).mockResolvedValue([]);
  vi.mocked(prisma.activity.findUnique).mockResolvedValue({ id: "a1", name: "Fall hunt" } as never);
  vi.mocked(listAllGroups).mockResolvedValue([]);
  vi.mocked(prisma.activityEvent.count).mockResolvedValue(0);
  vi.mocked(activities.resolveActivityRoster).mockResolvedValue([]);
  vi.mocked(activities.listActivityTeams).mockResolvedValue([]);
});

describe("onboarding loaders", () => {
  it.each([true, false])("report the viewer's real admin status (%s)", async (admin) => {
    vi.mocked(isAdmin).mockResolvedValue(admin);
    expect(((await listLoader(args())) as any).viewerIsAdmin).toBe(admin);
    expect(((await detailLoader(args({ id: "a1" }))) as any).viewerIsAdmin).toBe(admin);
  });

  it("404s an unknown activity", async () => {
    vi.mocked(prisma.activity.findUnique).mockResolvedValue(null);
    await expect(detailLoader(args({ id: "nope" }))).rejects.toMatchObject({ status: 404 });
  });
});

describe("onboarding breadcrumbs", () => {
  const labels = (trail: { label: string }[]) => trail.map((c) => c.label);

  it("reads Admin › Onboarding on the list", () => {
    expect(labels(listHandle.breadcrumbTrail({ viewerIsAdmin: true }))).toEqual(["Admin", "Onboarding"]);
  });

  it("reads Admin › Onboarding › <name> on an activity", () => {
    expect(
      labels(detailHandle.breadcrumbTrail({ activity: { name: "Fall hunt" }, viewerIsAdmin: false })),
    ).toEqual(["Admin", "Onboarding", "Fall hunt"]);
  });
});

describe("onboarding actions call the activity owners", () => {
  const post = (fields: Record<string, string>) =>
    new Request("http://x/admin/onboarding", { method: "POST", body: new URLSearchParams(fields) });

  it("creates with the actor and request", async () => {
    vi.mocked(activities.createActivity).mockResolvedValue({ id: "a9" } as never);
    const request = post({ name: "Hunt", kind: "scavenger_hunt" });
    await listAction({ request, params: {}, context: {} } as never);
    expect(activities.createActivity).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Hunt", kind: "scavenger_hunt" }),
      "u1",
      request,
    );
  });

  it("clones from the list with the actor and request", async () => {
    vi.mocked(activities.cloneActivity).mockResolvedValue({ id: "a2" } as never);
    const request = post({ intent: "clone", id: "a1" });
    await listAction({ request, params: {}, context: {} } as never);
    expect(activities.cloneActivity).toHaveBeenCalledWith("a1", "u1", request);
  });

  it("sets status with the actor and request", async () => {
    const request = post({ intent: "publish" });
    await detailAction({ request, params: { id: "a1" }, context: {} } as never);
    expect(activities.setActivityStatus).toHaveBeenCalledWith("a1", "Published", "u1", request);
  });

  it("deletes with the actor and request when there are no participation events", async () => {
    const request = post({ intent: "delete" });
    await detailAction({ request, params: { id: "a1" }, context: {} } as never);
    expect(activities.deleteActivity).toHaveBeenCalledWith("a1", "u1", request);
  });

  it("saves the activity and its teams with the actor and request", async () => {
    const request = post({ name: "Hunt", scoring: "Team", teams: "[]" });
    await detailAction({ request, params: { id: "a1" }, context: {} } as never);
    expect(activities.updateActivity).toHaveBeenCalledWith("a1", expect.objectContaining({ name: "Hunt" }), "u1", request);
    expect(activities.saveActivityTeams).toHaveBeenCalledWith("a1", [], "u1", request);
  });
});

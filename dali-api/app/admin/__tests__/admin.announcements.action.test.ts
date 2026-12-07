import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { scheduledAnnouncement: { findUnique: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock("~/lib/announcement-records.server", () => ({ cancelScheduledAnnouncement: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isAdmin: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ listVisibleGroupsForUser: vi.fn() }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { cancelScheduledAnnouncement } from "~/lib/announcement-records.server";
import { action } from "~/core/routes/core.communications.announcements";

function cancel(id: string, intent = "cancel-scheduled") {
  const body = new FormData();
  body.set("intent", intent);
  body.set("id", id);
  return action({
    request: new Request("http://localhost/admin/announcements", { method: "POST", body }),
    params: {},
    context: {},
  } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(cancelScheduledAnnouncement).mockResolvedValue(true);
});

describe("admin.announcements action", () => {
  it("cancels through the owner as the signed-in user", async () => {
    expect(await cancel("sa-1")).toEqual({ ok: true, canceled: true });
    expect(cancelScheduledAnnouncement).toHaveBeenCalledExactlyOnceWith("sa-1", {
      userId: "u1",
      request: expect.any(Request),
    });
  });

  it("reports not canceled when the announcement already went out or was already canceled", async () => {
    vi.mocked(cancelScheduledAnnouncement).mockResolvedValue(false);
    expect(await cancel("sa-1")).toEqual({ ok: true, canceled: false });
  });

  it("does nothing for another intent", async () => {
    await cancel("sa-1", "other");
    expect(cancelScheduledAnnouncement).not.toHaveBeenCalled();
  });
});

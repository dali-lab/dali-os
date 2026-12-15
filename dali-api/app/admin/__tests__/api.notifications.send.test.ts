import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { form: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/announcement-records.server", () => ({
  scheduleAnnouncement: vi.fn(),
  sendAnnouncementNow: vi.fn(),
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/collab/blocknote-server", () => ({ renderAnnouncementBody: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { scheduleAnnouncement, sendAnnouncementNow } from "~/lib/announcement-records.server";
import { action } from "~/admin/routes/api.notifications.send";

function post(body: unknown) {
  return action({
    request: new Request("http://localhost/api/notifications/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
    params: {},
    context: {},
  } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isCore).mockResolvedValue(true);
  vi.mocked(sendAnnouncementNow).mockResolvedValue({ ok: true, count: 42 });
  vi.mocked(scheduleAnnouncement).mockResolvedValue({ id: "sa-1" } as never);
});

describe("POST /api/notifications/send", () => {
  it("sends an instant announcement through the owner as the caller", async () => {
    const res = await post({
      title: "Office hours moved",
      body: "details",
      groupIds: ["g1", "g2"],
      userIds: ["u2"],
      isTodo: true,
      ccDartmouth: true,
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true, count: 42 });
    expect(sendAnnouncementNow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        createdByUserId: "u1",
        title: "Office hours moved",
        groupIds: ["g1", "g2"],
        userIds: ["u2"],
        isTodo: true,
        ccDartmouth: true,
      }),
      { userId: "u1", request: expect.any(Request) },
    );
    expect(scheduleAnnouncement).not.toHaveBeenCalled();
  });

  it("schedules a future announcement through the owner", async () => {
    const sendAt = new Date(Date.now() + 3_600_000);

    const res = await post({ title: "Later", allMembers: true, sendAt: sendAt.toISOString() });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ ok: true, scheduled: true, id: "sa-1" });
    expect(sendAnnouncementNow).not.toHaveBeenCalled();
    expect(scheduleAnnouncement).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ createdByUserId: "u1", title: "Later", allMembers: true }),
      sendAt,
      { userId: "u1", request: expect.any(Request) },
    );
  });

  it("refuses a scheduled announcement with no audience before writing", async () => {
    const res = await post({ title: "Later", sendAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(res.status).toBe(400);
    expect(scheduleAnnouncement).not.toHaveBeenCalled();
  });

  it("returns the owner's refusal and the status it gave", async () => {
    vi.mocked(sendAnnouncementNow).mockResolvedValue({ ok: false, error: "No recipients resolved", status: 400 });
    const res = await post({ title: "Empty group", groupIds: ["g-empty"] });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "No recipients resolved" });
  });

  it("does nothing when the caller is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    const res = await post({ title: "Nope", allMembers: true });
    expect(res.status).toBe(403);
    expect(sendAnnouncementNow).not.toHaveBeenCalled();
  });
});

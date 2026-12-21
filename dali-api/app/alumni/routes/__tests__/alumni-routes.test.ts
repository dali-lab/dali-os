import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/alumni/lib/access.server", () => ({ gateAlumniOutreach: vi.fn(), gateResponse: vi.fn() }));
vi.mock("~/alumni/lib/roster-actions.server", () => ({ handleRosterAction: vi.fn() }));
vi.mock("~/alumni/lib/alumni-roster.server", () => ({ loadRosterRows: vi.fn() }));
vi.mock("~/alumni/lib/outreach-board.server", () => ({ loadOutreachProgress: vi.fn() }));
vi.mock("~/core/coreNav", () => ({ coreHandle: vi.fn(() => ({})) }));
vi.mock("~/alumni/components/AlumniPage", () => ({ AlumniPage: () => null }));

import { gateAlumniOutreach, gateResponse } from "~/alumni/lib/access.server";
import { handleRosterAction } from "~/alumni/lib/roster-actions.server";
import { loadRosterRows } from "~/alumni/lib/alumni-roster.server";
import { loadOutreachProgress } from "~/alumni/lib/outreach-board.server";
import { action } from "../api.alumni-roster";
import { loader, shouldRevalidate } from "../core.alumni";

const post = (body: unknown, method = "POST") =>
  action({
    request: new Request("https://os.test/api/alumni-roster", { method, body: typeof body === "string" ? body : JSON.stringify(body) }),
  } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(gateAlumniOutreach).mockResolvedValue({ ok: true, userId: "u1", userName: "Ada Lovelace", isAdmin: false });
  vi.mocked(handleRosterAction).mockResolvedValue({ status: 200, body: { queued: 1 } });
});

describe("POST /api/alumni-roster", () => {
  it("runs the action for Core and returns its body and status", async () => {
    const res = await post({ intent: "newLinks", userIds: ["a"] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: 1 });
    expect(handleRosterAction).toHaveBeenCalledWith({ intent: "newLinks", userIds: ["a"] });
  });

  it("is 401 signed out and 403 for a non-Core member or a flag that is off, doing nothing", async () => {
    vi.mocked(gateAlumniOutreach).mockResolvedValue({ ok: false, kind: "login" });
    expect((await post({})).status).toBe(401);
    vi.mocked(gateAlumniOutreach).mockResolvedValue({ ok: false, kind: "forbidden" });
    expect((await post({})).status).toBe(403);
    expect(handleRosterAction).not.toHaveBeenCalled();
  });

  it("rejects other methods and passes a malformed body on as invalid", async () => {
    expect((await post({}, "PUT")).status).toBe(405);
    await post("not json");
    expect(handleRosterAction).toHaveBeenCalledWith(null);
  });
});

describe("/core/alumni loader", () => {
  it("returns roster rows and an empty outreach board when the taskboard is off", async () => {
    vi.mocked(loadRosterRows).mockResolvedValue([{ id: "u1" }] as never);
    vi.mocked(loadOutreachProgress).mockResolvedValue(null);
    const out = await loader({ request: new Request("https://os.test/core/alumni") } as never);
    expect(out).toEqual({
      rows: [{ id: "u1" }],
      outreach: {
        board: null,
        extras: { initiatives: [], declines: [], eventOptions: [], meetingOptions: [] },
        currentUserId: "u1",
        owners: [],
      },
    });
  });

  it("hands the outreach board, extras and owners to the page", async () => {
    vi.mocked(loadRosterRows).mockResolvedValue([] as never);
    const extras = { initiatives: [{ id: "e1" }], declines: [], eventOptions: [], meetingOptions: [] };
    vi.mocked(loadOutreachProgress).mockResolvedValue({
      progress: { projectId: "p1" },
      tasks: [{ id: "t1" }],
      options: { members: [] },
      extras,
      members: [{ id: "u2", name: "Grace Hopper", photoUrl: "https://img.example/grace.png" }],
    } as never);
    const out = (await loader({ request: new Request("https://os.test/core/alumni") } as never)) as never as {
      outreach: { board: Record<string, unknown>; extras: unknown; owners: unknown };
    };
    expect(out.outreach.board).toMatchObject({ data: { projectId: "p1" }, tasks: [{ id: "t1" }], currentUserId: "u1", currentUserName: "Ada Lovelace" });
    expect(out.outreach.extras).toBe(extras);
    expect(out.outreach.owners).toEqual([{ id: "u2", name: "Grace Hopper", photoUrl: "https://img.example/grace.png" }]);
  });

  it("throws the gate's response for everyone else and loads nothing", async () => {
    const denied = new Response(null, { status: 302 });
    vi.mocked(gateAlumniOutreach).mockResolvedValue({ ok: false, kind: "forbidden" });
    vi.mocked(gateResponse).mockReturnValue(denied);
    await expect(loader({ request: new Request("https://os.test/core/alumni") } as never)).rejects.toBe(denied);
    expect(loadRosterRows).not.toHaveBeenCalled();
    expect(loadOutreachProgress).not.toHaveBeenCalled();
  });

  it("does not reload for tab, search and filter changes", () => {
    const args = {
      currentUrl: new URL("https://os.test/core/alumni"),
      nextUrl: new URL("https://os.test/core/alumni?tab=roster&stage=invited"),
      defaultShouldRevalidate: true,
    };
    expect(shouldRevalidate(args as never)).toBe(false);
    expect(shouldRevalidate({ ...args, formMethod: "POST" } as never)).toBe(true);
  });
});

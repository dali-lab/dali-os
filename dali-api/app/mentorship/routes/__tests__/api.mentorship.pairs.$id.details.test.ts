import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("../../lib/pair-details.server", () => ({
  pairForParticipant: vi.fn(),
  addGoal: vi.fn(async () => ({ id: "g1" })),
  setGoalDone: vi.fn(async () => true),
  deleteGoal: vi.fn(async () => true),
  setOneOnOne: vi.fn(),
  ensureSharedNotepad: vi.fn(async () => ({ pageId: "p1" })),
}));

import { requireAuth } from "~/lib/auth";
import * as details from "../../lib/pair-details.server";
import { action } from "../api.mentorship.pairs.$id.details";

const PAIR = { mentorId: "mentor", menteeId: "mentee", termId: "t1" };

function call(body: unknown, as = "mentee", method = "POST") {
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: as } } as never);
  const request = new Request("http://x/api/mentorship/pairs/pair1/details", {
    method,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  return action({ request, params: { id: "pair1" } } as never) as Promise<Response>;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(details.pairForParticipant).mockResolvedValue(PAIR);
});

describe("POST /api/mentorship/pairs/:id/details", () => {
  it("refuses anyone outside the pairing", async () => {
    vi.mocked(details.pairForParticipant).mockResolvedValue(null);
    expect((await call({ intent: "add-goal", text: "x" }, "stranger")).status).toBe(403);
    expect(details.addGoal).not.toHaveBeenCalled();
  });

  it("adds a trimmed goal for either person", async () => {
    const res = await call({ intent: "add-goal", text: "  Lead a workshop  " });
    expect(await res.json()).toEqual({ id: "g1" });
    expect(details.addGoal).toHaveBeenCalledWith(PAIR, "Lead a workshop", "mentee");
  });

  it("rejects an empty or overlong goal", async () => {
    expect((await call({ intent: "add-goal", text: "   " })).status).toBe(400);
    expect((await call({ intent: "add-goal", text: "x".repeat(201) })).status).toBe(400);
    expect(details.addGoal).not.toHaveBeenCalled();
  });

  it("checks off and deletes goals in this pairing only", async () => {
    await call({ intent: "set-goal-done", goalId: "g1", done: true }, "mentor");
    expect(details.setGoalDone).toHaveBeenCalledWith(PAIR, "g1", true);
    vi.mocked(details.deleteGoal).mockResolvedValueOnce(false);
    expect((await call({ intent: "delete-goal", goalId: "other" })).status).toBe(404);
  });

  it("lets either person reschedule the 1:1, and validates the time", async () => {
    expect((await call({ intent: "set-one-on-one", weekday: 4, minute: 960, timeZone: "America/New_York" })).status).toBe(200);
    expect((await call({ intent: "set-one-on-one", weekday: 9, minute: 960, timeZone: "America/New_York" }, "mentor")).status).toBe(400);
    expect((await call({ intent: "set-one-on-one", weekday: 4, minute: 960, timeZone: "Not/AZone" }, "mentor")).status).toBe(400);
    expect((await call({ intent: "set-one-on-one", weekday: 4, minute: 960, timeZone: "America/New_York" }, "mentor")).status).toBe(200);
    expect(details.setOneOnOne).toHaveBeenCalledWith(PAIR, { weekday: 4, minute: 960, timeZone: "America/New_York" });
  });

  it("clears the 1:1 time when the mentor sends no weekday", async () => {
    await call({ intent: "set-one-on-one", weekday: null }, "mentor");
    expect(details.setOneOnOne).toHaveBeenCalledWith(PAIR, null);
  });

  it("returns the shared notepad page", async () => {
    expect(await (await call({ intent: "ensure-notepad" })).json()).toEqual({ pageId: "p1" });
    expect(details.ensureSharedNotepad).toHaveBeenCalledWith(PAIR, "mentee");
  });

  it("rejects other methods and unknown intents", async () => {
    expect((await call(null, "mentee", "GET")).status).toBe(405);
    expect((await call({ intent: "nope" })).status).toBe(400);
  });
});

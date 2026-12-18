import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ guard: vi.fn(), count: vi.fn() }));
vi.mock("../guard.server", () => ({ guardExpenses: m.guard }));
vi.mock("../../lib/expenses.server", () => ({ countAwaitingReview: m.count }));

import { loader } from "../api.expenses.review-count";

const run = async () => (await loader({ request: new Request("https://os.example/api/expenses/review-count") } as never)) as Response;
const viewer = (over = {}) => ({ userId: "u", isCore: true, isStaff: true, ownedCardIds: [], ...over });

beforeEach(() => vi.resetAllMocks());

describe("expense review count", () => {
  it("counts what is waiting on a reviewer", async () => {
    m.guard.mockResolvedValue({ ok: true, viewer: viewer() });
    m.count.mockResolvedValue(4);
    expect(await (await run()).json()).toEqual({ count: 4 });
    expect(m.guard).toHaveBeenCalledWith(expect.any(Request), { write: false, page: false });
  });
  it("is zero outside Core without counting", async () => {
    m.guard.mockResolvedValue({ ok: true, viewer: viewer({ isCore: false, isStaff: false }) });
    expect(await (await run()).json()).toEqual({ count: 0 });
    expect(m.count).not.toHaveBeenCalled();
  });
  it("is zero when the guard 404s, as for alumni", async () => {
    m.guard.mockResolvedValue({ ok: false, response: new Response(null, { status: 404 }) });
    expect(await (await run()).json()).toEqual({ count: 0 });
  });
  it("passes other refusals through", async () => {
    m.guard.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await run()).status).toBe(401);
  });
});

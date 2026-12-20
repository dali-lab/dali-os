import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ hasCycleAccess: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  handlePreflight: () => null,
  withCors: (_req: Request, res: Response) => res,
}));
vi.mock("~/hiring/lib/scheduling", () => ({ computeAvailableSlots: vi.fn() }));
vi.mock("~/hiring/lib/interview-rounds.server", () => ({ invitedRoundId: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { hasCycleAccess } from "~/lib/roles";
import { computeAvailableSlots } from "~/hiring/lib/scheduling";
import { invitedRoundId } from "~/hiring/lib/interview-rounds.server";
import { loader } from "~/hiring/routes/api.cycles.$cycleId.available-slots";

const db = prisma as any;
const SLOTS = [{ startTime: "2030-04-15T13:00:00.000Z", endTime: "2030-04-15T13:30:00.000Z" }];

const get = (query: string) =>
  loader({
    request: new Request(`http://localhost/api/hiring/cycles/c1/available-slots?${query}`),
    params: { cycleId: "c1" },
    context: {},
  } as any);

const da = (id: string, domainId: string, interviews: unknown[] = []) => ({ id, domainId, interviews });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "applicant" } } as any);
  vi.mocked(hasCycleAccess).mockResolvedValue(false);
  vi.mocked(computeAvailableSlots).mockResolvedValue(SLOTS as any);
  vi.mocked(invitedRoundId).mockResolvedValue("interviews");
  db.domainApplication = { findMany: vi.fn().mockResolvedValue([da("da-dev", "dev")]) };
  db.interviewConfig = { findUnique: vi.fn().mockResolvedValue({ rooms: [] }) };
});

describe("GET available-slots", () => {
  it("400s without a domainId", async () => {
    expect((await get("")).status).toBe(400);
  });

  it("only looks at the caller's selected applications for the requested domain", async () => {
    await get("domainId=dev");

    expect(db.domainApplication.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          selected: true,
          domainId: { in: ["dev"] },
          application: { userId: "applicant", applicationCycleId: "c1" },
        },
      }),
    );
  });

  it("403s a domain the caller didn't apply to", async () => {
    db.domainApplication.findMany.mockResolvedValue([]);

    expect((await get("domainId=someone-elses")).status).toBe(403);
    expect(computeAvailableSlots).not.toHaveBeenCalled();
  });

  it("403s when the requested domain isn't invited", async () => {
    db.domainApplication.findMany.mockResolvedValue([da("da-dev", "dev")]);
    vi.mocked(invitedRoundId).mockResolvedValue(null);

    expect((await get("domainId=dev")).status).toBe(403);
    expect(invitedRoundId).toHaveBeenCalledWith("da-dev");
  });

  it("uses the round of the requested domain's released invite", async () => {
    db.domainApplication.findMany.mockResolvedValue([da("da-design", "design")]);
    vi.mocked(invitedRoundId).mockImplementation(async (id) => (id === "da-design" ? "round-2" : "interviews"));

    await get("domainId=design&round=interviews");

    expect(computeAvailableSlots).toHaveBeenCalledWith("c1", "round-2", ["design"], "online");
  });

  it("offers online slots and says so when the round has no rooms", async () => {
    const res = await get("domainId=dev&mode=in-person");

    expect(computeAvailableSlots).toHaveBeenCalledWith("c1", "interviews", ["dev"], "online");
    expect(res.headers.get("X-Interview-Mode")).toBe("online");
    expect(await res.json()).toEqual(SLOTS);
  });

  it("offers in-person slots when the round has rooms", async () => {
    db.interviewConfig.findUnique.mockResolvedValue({ rooms: [{ id: "r1" }] });

    const res = await get("domainId=dev&mode=online");

    expect(computeAvailableSlots).toHaveBeenCalledWith("c1", "interviews", ["dev"], "in-person");
    expect(res.headers.get("X-Interview-Mode")).toBe("in-person");
  });

  it("keeps a booked interview's mode when offering times to reschedule", async () => {
    db.domainApplication.findMany.mockResolvedValue([
      da("da-dev", "dev", [{ roomId: null, interviewRoundId: "interviews" }]),
    ]);
    db.interviewConfig.findUnique.mockResolvedValue({ rooms: [{ id: "r1" }] });

    await get("domainId=dev");

    expect(computeAvailableSlots).toHaveBeenCalledWith("c1", "interviews", ["dev"], "online");
  });

  it("lets cycle members pick the round and mode", async () => {
    vi.mocked(hasCycleAccess).mockResolvedValue(true);

    const res = await get("domainId=dev&round=round-2&mode=in-person");

    expect(res.status).toBe(200);
    expect(computeAvailableSlots).toHaveBeenCalledWith("c1", "round-2", ["dev"], "in-person");
    expect(db.domainApplication.findMany).not.toHaveBeenCalled();
  });
});

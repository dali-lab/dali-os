import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/member-landing.server", () => ({ memberLandingFor: vi.fn() }));
vi.mock("~/hiring/lib/cycles", () => ({ getActiveCycles: vi.fn() }));
vi.mock("~/hiring/lib/public-hiring-events.server", () => ({ upcomingPublicHiringEvents: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({ listCatalog: vi.fn(), registrationOpen: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { memberLandingFor } from "~/lib/member-landing.server";
import { getActiveCycles } from "~/hiring/lib/cycles";
import { listCatalog, registrationOpen } from "~/education/lib/offerings.server";
import { upcomingPublicHiringEvents } from "~/hiring/lib/public-hiring-events.server";
import { loader } from "~/routes/portal";

const m = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const run = () => loader({ request: new Request("http://localhost/portal") } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "member", firstName: "Ada" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(false);
  vi.mocked(getActiveCycles).mockResolvedValue([] as never);
  vi.mocked(listCatalog).mockResolvedValue([] as never);
  vi.mocked(upcomingPublicHiringEvents).mockResolvedValue([]);
  m.application.count = vi.fn().mockResolvedValue(0);
  m.educationApplication.count = vi.fn().mockResolvedValue(0);
});

describe("portal home loader", () => {
  it("keeps a DALI-email account with no member row on the portal", async () => {
    const out = (await run()) as { firstName: string };
    expect(out.firstName).toBe("Ada");
  });

  it("sends a lab member to where the member app lands them", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    vi.mocked(memberLandingFor).mockResolvedValue("/onboarding");
    const res = (await run()) as Response;
    expect(res.headers.get("Location")).toBe("/onboarding");
    expect(memberLandingFor).toHaveBeenCalledWith("u1", null, expect.any(Request));
  });

  it("says whether there are any applications to show", async () => {
    expect(((await run()) as { hasApplications: boolean }).hasApplications).toBe(false);
    m.educationApplication.count.mockResolvedValue(1);
    expect(((await run()) as { hasApplications: boolean }).hasApplications).toBe(true);
    m.educationApplication.count.mockResolvedValue(0);
    m.application.count.mockResolvedValue(2);
    expect(((await run()) as { hasApplications: boolean }).hasApplications).toBe(true);
  });

  it("lists current courses, then sign-ups waiting, then what is open", async () => {
    const o = (id: string, over: Record<string, unknown>) => ({
      id, title: id, type: "Workshop", myStatus: null, closedOutAt: null, endsAt: null, startsAt: null, sessionCount: 1, locations: [], openAssignments: 0, ...over,
    });
    vi.mocked(registrationOpen).mockImplementation(((x: { id: string }) => x.id.startsWith("open")) as never);
    vi.mocked(listCatalog).mockResolvedValue([
      o("open-later", { startsAt: new Date("2027-02-10T00:00:00Z"), locations: ["DALI Space"] }),
      o("waiting", { myStatus: "Waitlisted" }),
      o("mine", { myStatus: "Approved", openAssignments: 2 }),
      o("over", { myStatus: "Approved", closedOutAt: new Date(), openAssignments: 5 }),
    ] as never);
    const out = (await run()) as unknown as {
      courses: { id: string; openAssignments: number }[];
      offerings: { id: string; detail: string; myStatus: string | null }[];
    };
    expect(out.courses).toEqual([{ id: "mine", title: "mine", openAssignments: 2 }]);
    expect(out.offerings.map((x) => [x.id, x.myStatus])).toEqual([["mine", "Approved"], ["waiting", "Waitlisted"], ["open-later", null]]);
    expect(out.offerings[0].detail).toBe("Workshop. Dates to come");
    expect(out.offerings[2].detail).toMatch(/^Workshop\. Tue, Feb 9,( 2027,)? 7:00 PM ET\. DALI Space$/);
  });

  it("shows upcoming events for the active cycles to every student", async () => {
    vi.mocked(getActiveCycles).mockResolvedValue([{ id: "c1", name: "Winter", currentStatus: "Upcoming" }] as never);
    const event = { id: "e1", kind: "InfoSession" as const, title: "Info night", startsAt: new Date(), endsAt: new Date(), location: null };
    vi.mocked(upcomingPublicHiringEvents).mockResolvedValue([event]);
    const out = (await run()) as { hiringEvents: unknown[] };
    expect(upcomingPublicHiringEvents).toHaveBeenCalledWith(["c1"]);
    expect(out.hiringEvents).toEqual([event]);
  });
});

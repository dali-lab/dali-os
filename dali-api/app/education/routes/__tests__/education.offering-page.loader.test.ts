import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: { educationApplication: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/collab/export", () => ({ collabDocToHtml: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/education/lib/offering-surface.server", () => ({ withdrawOfferingAction: vi.fn(), loadHub: vi.fn(), hubAction: vi.fn() }));
vi.mock("~/education/lib/manage-offering.server", () => ({ loadManageOffering: vi.fn() }));
vi.mock("~/education/lib/manage-offering-actions.server", () => ({ runManageOfferingAction: vi.fn() }));
vi.mock("~/education/lib/apply.server", () => ({ getMyApplication: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({
  getOfferingDetail: vi.fn(),
  registrationOpen: vi.fn(),
}));

import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { isOfferingManager } from "~/education/lib/access.server";
import { getOfferingDetail, registrationOpen } from "~/education/lib/offerings.server";
import { getMyApplication } from "~/education/lib/apply.server";
import { hubAction, loadHub, withdrawOfferingAction } from "~/education/lib/offering-surface.server";
import { loadManageOffering } from "~/education/lib/manage-offering.server";
import { runManageOfferingAction } from "~/education/lib/manage-offering-actions.server";
import { action, loader } from "../education.$offeringId";
import { loader as oldHub } from "../education.$offeringId.hub";
import { loader as oldManage } from "../education.manage.$offeringId";
import { action as portalAction, loader as portalLoader } from "~/routes/portal.education.$offeringId";

const offering = (status: string) => ({
  id: "o1",
  title: "Figma Shortcuts",
  status,
  type: "Miniseries",
  descriptionDocId: null,
  capacity: 20,
  approvedCount: 0,
  registrationOpensAt: new Date("2026-01-01T00:00:00Z"),
  registrationClosesAt: new Date("2026-02-01T00:00:00Z"),
  photos: [],
  sessions: [],
  instructors: [],
});
const applied = (status: string, waitlistRank: number | null = null) =>
  vi.mocked(getMyApplication).mockResolvedValue({ status, waitlistRank } as never);

const runPortal = () =>
  portalLoader({
    request: new Request("http://x/portal/education/o1"),
    params: { offeringId: "o1" },
  } as never) as Promise<any>;

const run = (search = "") =>
  loader({
    request: new Request(`http://x/education/o1${search}`),
    params: { offeringId: "o1" },
  } as never) as Promise<any>;

async function status(promise: Promise<unknown>) {
  try {
    await promise;
    return 200;
  } catch (e) {
    return (e as Response).status;
  }
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "google" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(isOfferingManager).mockResolvedValue(false);
  vi.mocked(getMyApplication).mockResolvedValue(null as never);
  vi.mocked(loadHub).mockResolvedValue({ hub: { offering: { id: "o1" } }, collabToken: null } as never);
  vi.mocked(loadManageOffering).mockResolvedValue({ offering: offering("Published") } as never);
  vi.mocked(registrationOpen).mockReturnValue(false);
});

describe("offering page access", () => {
  it("lets any member open an archived offering, without applying", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Archived") as never);
    const out = await run();
    expect(out.course.id).toBe("o1");
    expect(out.signUp.canApply).toBe(false);
  });

  it("hides a draft from members who neither manage nor applied to it", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Draft") as never);
    expect(await status(run())).toBe(404);
  });

  it("shows a draft to its managers", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Draft") as never);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await status(run())).toBe(200);
  });
});

describe("member offering page status", () => {
  it("passes a waitlisted member's place in line through", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never);
    applied("Waitlisted", 4);
    expect((await run()).signUp.myWaitlistRank).toBe(4);
  });
});

describe("offering page for non-members", () => {
  it("sends someone who doesn't manage it to the portal copy of the same course", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "dartmouth" } } as never);
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never);
    const res = (await run()) as Response;
    expect(res.headers.get("Location")).toBe("/portal/education/o1");
  });

  it("keeps a lab member without a DALI email on the member page", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "dartmouth" } } as never);
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never);
    expect((await run()).course.id).toBe("o1");
  });
});

describe("portal offering page", () => {
  beforeEach(() => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "a1", type: "dartmouth" } } as never);
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    vi.mocked(getMyApplication).mockResolvedValue(null as never);
  });

  it("opens a past (archived) course for an applicant, with no sign-up", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Archived") as never);
    const out = await runPortal();
    expect(out.course.id).toBe("o1");
    expect(out.signUp.canApply).toBe(false);
    expect(out.signUp.isManager).toBe(false);
  });

  it("hides a draft unless the applicant applied to it", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Draft") as never);
    expect(await status(runPortal())).toBe(404);
    vi.mocked(getMyApplication).mockResolvedValue({ status: "Submitted" } as never);
    expect(await status(runPortal())).toBe(200);
  });

  it("lets an open, published course be signed up for", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never);
    vi.mocked(registrationOpen).mockReturnValue(true);
    expect((await runPortal()).signUp.canApply).toBe(true);
  });

  it("passes a waitlisted applicant's place in line through", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never);
    vi.mocked(getMyApplication).mockResolvedValue({ status: "Waitlisted", waitlistRank: 2 } as never);
    const out = await runPortal();
    expect(out.signUp.myStatus).toBe("Waitlisted");
    expect(out.signUp.myWaitlistRank).toBe(2);
  });

  it("says when a published course opens for sign-ups, if not yet", async () => {
    const opens = new Date(Date.now() + 3 * 86_400_000);
    vi.mocked(getOfferingDetail).mockResolvedValue({
      ...offering("Published"),
      registrationOpensAt: opens,
      requiresReview: true,
    } as never);
    const out = await runPortal();
    expect(out.signUp.opensAt).toEqual(opens);
    expect(out.signUp.offering.requiresReview).toBe(true);
    expect(typeof out.signUp.now).toBe("string");
  });

  it("sends lab members to the member page", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "member" } } as never);
    vi.mocked(isLabMemberSession).mockResolvedValue(true);
    const res = (await runPortal()) as Response;
    expect(res.headers.get("Location")).toBe("/education/o1");
  });

  it("keeps a DALI-email account with no member row on the portal page", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", type: "member" } } as never);
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Archived") as never);
    expect((await runPortal()).course.id).toBe("o1");
  });
});

describe("one address for a course", () => {
  beforeEach(() => void vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never));

  it("gives the people who run it every tab", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect((await run()).view).toBe("manage");
  });

  it("gives an enrolled student the course, and everyone else the sign-up page", async () => {
    applied("Approved");
    expect((await run()).view).toBe("student");
    for (const status of ["Submitted", "Waitlisted", "Rejected", "Withdrawn"]) {
      applied(status);
      expect((await run()).view).toBe("sign-up");
    }
    expect(loadManageOffering).not.toHaveBeenCalled();
  });

  it("previews the student and sign-up pages for the people who run it", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await run("?as=student")).toMatchObject({ view: "student", preview: true });
    expect(await run("?as=applicant")).toMatchObject({ view: "sign-up", preview: true });
  });

  it.each(["Approved", "Submitted", "Waitlisted"])("opens a manager's own page first once they are %s", async (own) => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    applied(own);
    const view = own === "Approved" ? "student" : "sign-up";
    for (const search of ["", "?tab=sessions", "?as=student", "?as=applicant"]) {
      expect(await run(search)).toMatchObject({ view, preview: false, ownPlace: true });
    }
    expect(await run("?as=manage")).toMatchObject({ view: "manage", ownPlace: true });
  });

  it("names the instructor view in the address when a manager with their own place opens one of its tabs", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    applied("Approved");
    const goes = async (search: string) => ((await run(search)) as Response).headers.get("Location");
    expect(await goes("?tab=applications")).toBe("/education/o1?as=manage&tab=applications");
    expect(await goes("?tab=sessions&view=attendance")).toBe("/education/o1?as=manage&tab=sessions&view=attendance");
    expect(await goes("?as=student&tab=settings")).toBe("/education/o1?as=manage&tab=settings");
    expect(loadManageOffering).not.toHaveBeenCalled();
  });

  it.each(["Rejected", "Withdrawn"])("keeps the instructor view first for a manager who is %s", async (own) => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    applied(own);
    expect(await run()).toMatchObject({ view: "manage", ownPlace: false });
  });

  it("does not open the instructor view for someone who only asks for it", async () => {
    applied("Approved");
    expect(await run("?as=manage")).toMatchObject({ view: "student", ownPlace: false });
  });

  it("ignores a preview asked for by someone who doesn't run it", async () => {
    expect(await run("?as=student")).toMatchObject({ view: "sign-up", preview: false });
    expect(loadHub).not.toHaveBeenCalled();
  });

  it("never opens the manager view on the portal", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect((await runPortal()).view).toBe("sign-up");
  });

  it("lets an instructor from outside the lab open the course they run", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect((await run()).view).toBe("manage");
  });
});

describe("course actions", () => {
  const send = (run: typeof action | typeof portalAction, intent: string) =>
    run({
      request: new Request("http://x/education/o1", { method: "POST", body: new URLSearchParams({ intent }) }),
      params: { offeringId: "o1" },
    } as never);

  it("only sends a manager's request to the manage actions", async () => {
    await send(action, "delete-offering");
    expect(runManageOfferingAction).not.toHaveBeenCalled();
    expect(hubAction).toHaveBeenCalledOnce();
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    await send(action, "delete-offering");
    expect(runManageOfferingAction).toHaveBeenCalledOnce();
  });

  it("never runs a manage action from the portal", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    await send(portalAction, "delete-offering");
    expect(runManageOfferingAction).not.toHaveBeenCalled();
  });

  it("withdraws from either surface", async () => {
    await send(action, "withdraw");
    await send(portalAction, "withdraw");
    expect(withdrawOfferingAction).toHaveBeenCalledTimes(2);
    expect(hubAction).not.toHaveBeenCalled();
  });
});

describe("old addresses", () => {
  const go = async (load: typeof oldHub, path: string) => {
    const res = (await load({ request: new Request(`http://x${path}`), params: { offeringId: "o1" } } as never)) as Response;
    return [res.status, res.headers.get("Location")];
  };
  it("go to the course with their tab and query string", async () => {
    expect(await go(oldHub, "/education/o1/hub?tab=timeline")).toEqual([301, "/education/o1?tab=sessions"]);
    expect(await go(oldHub, "/education/o1/hub?as=student")).toEqual([301, "/education/o1?as=student"]);
    expect(await go(oldManage as never, "/education/manage/o1?tab=attendance&session=s2")).toEqual([
      301,
      "/education/o1?as=manage&tab=sessions&session=s2&view=attendance",
    ]);
    expect(await go(oldManage as never, "/education/manage/o1")).toEqual([301, "/education/o1?as=manage"]);
    expect(await go(oldManage as never, "/education/manage/o1?as=student")).toEqual([301, "/education/o1?as=manage"]);
  });
});

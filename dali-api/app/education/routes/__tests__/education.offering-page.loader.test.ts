import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: { educationApplication: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/collab/export", () => ({ collabDocToHtml: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/education/lib/offering-surface.server", () => ({ withdrawOfferingAction: vi.fn() }));
vi.mock("~/education/lib/apply.server", () => ({ getMyApplication: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({
  getOfferingDetail: vi.fn(),
  registrationOpen: vi.fn(),
}));

import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { getOfferingDetail, registrationOpen } from "~/education/lib/offerings.server";
import { getMyApplication } from "~/education/lib/apply.server";
import { loader } from "../education.$offeringId";
import { loader as portalLoader } from "~/routes/portal.education.$offeringId";

const offering = (status: string) => ({
  id: "o1",
  title: "Figma Shortcuts",
  status,
  descriptionDocId: null,
  sessions: [],
});

const runPortal = () =>
  portalLoader({
    request: new Request("http://x/portal/education/o1"),
    params: { offeringId: "o1" },
  } as never) as Promise<any>;

const run = () =>
  loader({
    request: new Request("http://x/education/o1"),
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
  vi.mocked(prisma.educationApplication.findUnique).mockResolvedValue(null as never);
  vi.mocked(registrationOpen).mockReturnValue(false);
});

describe("offering page access", () => {
  it("lets any member open an archived offering, without applying", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Archived") as never);
    const out = await run();
    expect(out.offering.id).toBe("o1");
    expect(out.canApply).toBe(false);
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
    vi.mocked(prisma.educationApplication.findUnique).mockResolvedValue({
      id: "a1",
      status: "Waitlisted",
      waitlistRank: 4,
    } as never);
    expect((await run()).myWaitlistRank).toBe(4);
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
    expect((await run()).offering.id).toBe("o1");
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
    expect(out.offering.id).toBe("o1");
    expect(out.canApply).toBe(false);
    expect(out.isManager).toBe(false);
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
    expect((await runPortal()).canApply).toBe(true);
  });

  it("passes a waitlisted applicant's place in line through", async () => {
    vi.mocked(getOfferingDetail).mockResolvedValue(offering("Published") as never);
    vi.mocked(getMyApplication).mockResolvedValue({ status: "Waitlisted", waitlistRank: 2 } as never);
    const out = await runPortal();
    expect(out.myStatus).toBe("Waitlisted");
    expect(out.myWaitlistRank).toBe(2);
  });

  it("says when a published course opens for sign-ups, if not yet", async () => {
    const opens = new Date(Date.now() + 3 * 86_400_000);
    vi.mocked(getOfferingDetail).mockResolvedValue({
      ...offering("Published"),
      registrationOpensAt: opens,
      requiresReview: true,
    } as never);
    const out = await runPortal();
    expect(out.opensAt).toEqual(opens);
    expect(out.offering.requiresReview).toBe(true);
    expect(typeof out.now).toBe("string");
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
    expect((await runPortal()).offering.id).toBe("o1");
  });
});

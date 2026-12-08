import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: { educationApplication: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/collab/export", () => ({ collabDocToHtml: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/education/lib/offering-surface.server", () => ({ withdrawOfferingAction: vi.fn() }));
vi.mock("~/education/lib/offerings.server", () => ({
  getOfferingDetail: vi.fn(),
  registrationOpen: vi.fn(),
}));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { isOfferingManager } from "~/education/lib/access.server";
import { getOfferingDetail, registrationOpen } from "~/education/lib/offerings.server";
import { loader } from "../education.$offeringId";

const offering = (status: string) => ({
  id: "o1",
  title: "Figma Shortcuts",
  status,
  descriptionDocId: null,
  sessions: [],
});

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

import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/lib/s3.server", () => ({ getDownloadUrl: vi.fn() }));
vi.mock("~/hiring/lib/application-reference-labels.server", () => ({
  applicationReferenceLabels: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { applicationReferenceLabels } from "~/hiring/lib/application-reference-labels.server";
import { loader } from "~/routes/portal.application";

const refQ = { key: "project", type: "reference", required: false, data: { label: "Project", referenceSource: "projects:all" } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getActiveCycleById).mockResolvedValue(null as never);
  (prisma as unknown as Record<string, unknown>).application = {
    findFirst: vi.fn().mockResolvedValue({
      applicationCycleId: "c1",
      answers: { project: "p1" },
      statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2026-12-01") }],
      applicationFormVersion: { questions: [refQ] },
      domainApplications: [],
    }),
  };
  vi.mocked(applicationReferenceLabels).mockResolvedValue({ p1: "Atlas" });
});

describe("portal.application loader", () => {
  it("returns project and domain names for the applicant's reference answers", async () => {
    const data = (await loader({ request: new Request("http://localhost/portal/application") } as never)) as {
      referenceLabels: Record<string, string>;
    };
    expect(data.referenceLabels).toEqual({ p1: "Atlas" });
    expect(applicationReferenceLabels).toHaveBeenCalledWith(
      expect.objectContaining({ answers: { project: "p1" }, generalChallengeVersion: { questions: [refQ] } }),
    );
  });
});

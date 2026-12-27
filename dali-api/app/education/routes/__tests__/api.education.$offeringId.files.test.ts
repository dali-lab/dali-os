import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { educationOffering: { findUnique: vi.fn() }, educationSession: { findUnique: vi.fn() } },
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ createFileWithVersion: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isOfferingManager } from "~/education/lib/access.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { action } from "../api.education.$offeringId.files";

const UUID = "0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11";
const MINE = `uploads/offering/o1/materials/${UUID}-u_u1_slides.pdf`;

function post(s3Key: string) {
  const request = new Request("http://localhost/api/education/o1/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Slides", s3Key, fileName: "slides.pdf", contentType: "application/pdf", sizeBytes: 10 }),
  });
  return action({ request, params: { offeringId: "o1" } } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(isOfferingManager).mockResolvedValue(true);
  vi.mocked(prisma.educationOffering.findUnique).mockResolvedValue({ id: "o1" } as never);
  vi.mocked(createFileWithVersion).mockResolvedValue({ id: "f1", versionId: "v1" });
});

describe("POST /api/education/:offeringId/files", () => {
  it("registers course material the manager uploaded for this offering", async () => {
    const res = await post(MINE);
    expect(res.status).toBe(201);
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: "u1", version: expect.objectContaining({ s3Key: MINE }) }),
    );
  });

  it.each([
    ["a key that was never issued", "uploads/offering/o1/materials/slides.pdf"],
    ["someone else's upload", `uploads/offering/o1/materials/${UUID}-u_u2_slides.pdf`],
    ["another offering's upload", `uploads/offering/o2/materials/${UUID}-u_u1_slides.pdf`],
    ["a student's submission", `uploads/education/submissions/a1/${UUID}-u_u2_essay.pdf`],
    ["a reserved key", `uploads/resumes/u2/${UUID}.pdf`],
    ["a key outside uploads", "private/slides.pdf"],
  ])("refuses %s and registers nothing", async (_label, s3Key) => {
    const res = await post(s3Key);
    expect(res.status).toBe(400);
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });

  it("403s someone who doesn't manage the offering", async () => {
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect((await post(MINE)).status).toBe(403);
  });
});

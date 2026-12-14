import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { project: { findUnique: vi.fn() } } }));
vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ createFileWithVersion: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { action } from "../api.projects.$id.files";

const UUID = "0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11";
const MINE = `uploads/project-files/p1/${UUID}-u_u1_deck.pdf`;

function post(s3Key: string) {
  const request = new Request("http://localhost/api/projects/p1/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Deck", s3Key, fileName: "deck.pdf", contentType: "application/pdf", sizeBytes: 10 }),
  });
  return action({ request, params: { id: "p1" } } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(prisma.project.findUnique).mockResolvedValue({ id: "p1" } as never);
  vi.mocked(createFileWithVersion).mockResolvedValue({ id: "f1", versionId: "v1" });
});

describe("POST /api/projects/:id/files", () => {
  it("registers a file the caller uploaded for this project", async () => {
    const res = await post(MINE);
    expect(res.status).toBe(201);
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "u1",
        file: { projectId: "p1", title: "Deck" },
        version: expect.objectContaining({ s3Key: MINE }),
      }),
    );
  });

  it.each([
    ["a key that was never issued", "uploads/project-files/p1/deck.pdf"],
    ["a teammate's upload", `uploads/project-files/p1/${UUID}-u_u2_deck.pdf`],
    ["another project's upload", `uploads/project-files/p2/${UUID}-u_u1_deck.pdf`],
    ["a Drive upload", `uploads/drive-files/${UUID}-u_u1_deck.pdf`],
    ["a reserved key", `uploads/resumes/u2/${UUID}.pdf`],
    ["another feature's object", `uploads/avatars/u2/${UUID}.webp`],
    ["a traversal", `uploads/project-files/p1/../../resumes/u2/${UUID}-u_u1_cv.pdf`],
    ["a key outside uploads", "private/deck.pdf"],
  ])("refuses %s and registers nothing", async (_label, s3Key) => {
    const res = await post(s3Key);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid file key" });
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });

  it("leaves the edit check in front of everything", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) } as never);
    expect((await post(MINE)).status).toBe(403);
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });
});

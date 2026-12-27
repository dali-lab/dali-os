import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/signing/lib/activate.server", () => ({ activateVersion: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { activateVersion } from "~/signing/lib/activate.server";
import { runSigningIssuance } from "~/jobs/signing-issuance.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockCurrentTerm = currentTerm as unknown as ReturnType<typeof vi.fn>;
const mockActivate = activateVersion as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-09-15T12:00:00Z");
const CTX = { now: NOW, lastSuccessAt: null, settings: {} };

beforeEach(() => {
  vi.resetAllMocks();
  mockCurrentTerm.mockResolvedValue({ id: "term-26f", code: "26F" });
  mockActivate.mockResolvedValue({ ok: true, bindingId: "b-new" });
});

describe("runSigningIssuance", () => {
  it("activates the last-enforced version for the current term through activateVersion", async () => {
    mockPrisma.signingDocument.findMany.mockResolvedValue([
      { id: "doc1", bindings: [{ versionId: "v1" }] },
    ]);
    mockPrisma.signingBinding.findUnique.mockResolvedValue(null);

    const result = await runSigningIssuance(CTX);

    expect(mockPrisma.signingDocument.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cadence: "PerTerm", archivedAt: null, bindings: { some: {} } },
      }),
    );
    expect(mockActivate).toHaveBeenCalledWith({
      documentId: "doc1",
      versionId: "v1",
      userId: null,
      termId: "term-26f",
    });
    expect(mockPrisma.signingBinding.create).not.toHaveBeenCalled();
    expect(result.items).toBe(1);
  });

  it("does nothing when the term's binding already exists", async () => {
    mockPrisma.signingDocument.findMany.mockResolvedValue([
      { id: "doc1", bindings: [{ versionId: "v1" }] },
    ]);
    mockPrisma.signingBinding.findUnique.mockResolvedValue({ id: "b-existing" });

    const result = await runSigningIssuance(CTX);

    expect(mockActivate).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("skips a document whose activation fails and keeps going", async () => {
    mockPrisma.signingDocument.findMany.mockResolvedValue([
      { id: "doc1", bindings: [{ versionId: "v1" }] },
      { id: "doc2", bindings: [{ versionId: "v2" }] },
    ]);
    mockPrisma.signingBinding.findUnique.mockResolvedValue(null);
    mockActivate
      .mockResolvedValueOnce({ error: "Version not found." })
      .mockResolvedValueOnce({ ok: true, bindingId: "b2" });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await runSigningIssuance(CTX);

    expect(mockActivate).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["document doc1: Version not found."] });
  });

  it("counts a document whose activation throws and keeps going", async () => {
    mockPrisma.signingDocument.findMany.mockResolvedValue([
      { id: "doc1", bindings: [{ versionId: "v1" }] },
      { id: "doc2", bindings: [{ versionId: "v2" }] },
    ]);
    mockPrisma.signingBinding.findUnique.mockResolvedValue(null);
    mockActivate.mockRejectedValueOnce(new Error("db down")).mockResolvedValueOnce({ ok: true, bindingId: "b2" });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await runSigningIssuance(CTX);

    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["document doc1: db down"] });
  });

  it("reports every activation failing with nothing issued", async () => {
    mockPrisma.signingDocument.findMany.mockResolvedValue([{ id: "doc1", bindings: [{ versionId: "v1" }] }]);
    mockPrisma.signingBinding.findUnique.mockResolvedValue(null);
    mockActivate.mockResolvedValue({ error: "Version not found." });
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await runSigningIssuance(CTX)).toMatchObject({ items: 0, failed: 1 });
  });

  it("no-ops when there is no current term", async () => {
    mockCurrentTerm.mockResolvedValue(null);
    const result = await runSigningIssuance(CTX);
    expect(result.note).toBe("no current term");
    expect(mockPrisma.signingDocument.findMany).not.toHaveBeenCalled();
  });
});

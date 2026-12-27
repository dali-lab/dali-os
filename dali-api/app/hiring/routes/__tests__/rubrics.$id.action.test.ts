import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    rubric: { findUnique: vi.fn(), update: vi.fn() },
    rubricVersion: { findFirst: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/auth", () => ({ requireCoreOrDomainLead: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/hiring/components/RubricDetail", () => ({ RubricDetail: () => null }));

import { prisma } from "~/lib/db.server";
import { requireCoreOrDomainLead } from "~/lib/auth";
import { emit } from "~/lib/events/emit.server";
import { action, loader } from "~/hiring/routes/rubrics.$id";

function submit(fields: Record<string, string>) {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return action({
    request: new Request("http://localhost/hiring/rubrics/r1", { method: "POST", body }),
    params: { id: "r1" },
    context: {},
  } as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireCoreOrDomainLead).mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } } as never);
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "u1" } as never);
  vi.mocked(prisma.rubricVersion.findFirst).mockResolvedValue({ versionNumber: 2 } as never);
  vi.mocked(prisma.rubricVersion.create).mockResolvedValue({ id: "rv3" } as never);
  vi.mocked(prisma.$transaction).mockImplementation(((fn: (tx: unknown) => unknown) => fn(prisma)) as never);
});

describe("rubrics.$id loader", () => {
  it("is not found for a rubric that does not exist", async () => {
    vi.mocked(prisma.rubric.findUnique).mockResolvedValue(null);
    await expect(
      loader({ request: new Request("http://localhost/hiring/rubrics/gone"), params: { id: "gone" }, context: {} } as never),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("rubrics.$id action", () => {
  it("logs the new version with its number and criteria count", async () => {
    await submit({ intent: "create-version", criteria: JSON.stringify([{ key: "a" }, { key: "b" }]) });

    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "hiring.rubric.version_created",
      entityId: "rv3",
      actor: { kind: "member", userId: "u1" },
      data: { rubricId: "r1", versionNumber: 3 },
      auditMetadata: { criteriaCount: 2 },
      request: expect.any(Request),
    });
  });

  it("renames the rubric and logs the old name", async () => {
    vi.mocked(prisma.rubric.findUnique).mockResolvedValue({ name: "Untitled rubric" } as never);
    await submit({ intent: "rename", name: "  Design  " });
    expect(prisma.rubric.update).toHaveBeenCalledExactlyOnceWith({ where: { id: "r1" }, data: { name: "Design" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(
      prisma,
      expect.objectContaining({ type: "hiring.rubric.renamed", entityId: "r1", auditMetadata: { name: "Design", before: "Untitled rubric" } }),
    );
  });

  it("writes nothing for a blank or unchanged name, a missing rubric, or someone who can't edit it", async () => {
    vi.mocked(prisma.rubric.findUnique).mockResolvedValue({ name: "Design" } as never);
    expect(((await submit({ intent: "rename", name: " " })) as Response).status).toBe(400);
    await submit({ intent: "rename", name: "Design" });
    vi.mocked(prisma.rubric.findUnique).mockResolvedValue(null);
    await expect(submit({ intent: "rename", name: "New" })).rejects.toMatchObject({ status: 404 });
    vi.mocked(requireCoreOrDomainLead).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    await submit({ intent: "rename", name: "New" });
    expect(prisma.rubric.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("logs nothing for other intents or when the gate refuses", async () => {
    await submit({ intent: "other" });
    vi.mocked(requireCoreOrDomainLead).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) } as never);
    await submit({ intent: "create-version", criteria: "[]" });
    expect(emit).not.toHaveBeenCalled();
  });
});

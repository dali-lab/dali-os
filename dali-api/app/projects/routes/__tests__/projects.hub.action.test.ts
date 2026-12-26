import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  term: { findUnique: vi.fn() },
  partnerOrg: { findUnique: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn(), getUserRoles: vi.fn() }));
vi.mock("~/lib/project-templates.server", () => ({ captureProjectTemplate: vi.fn(), instantiateProjectTemplate: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ ensureProjectGroup: vi.fn() }));
vi.mock("~/lib/infra/provision.server", () => ({
  provisionProjectInfra: vi.fn(async () => ({ errors: [] })),
  provisionRequestFromForm: vi.fn(() => ({})),
}));
vi.mock("~/lib/events/emit.server", () => ({ memberActor: vi.fn(), withEvents: vi.fn((fn: (tx: unknown) => unknown) => fn({})) }));
vi.mock("~/projects/lib/project-create.server", () => ({ insertProject: vi.fn(async () => ({ id: "p9", name: "Compass" })) }));
vi.mock("~/projects/lib/project-cover.server", () => ({}));
vi.mock("~/lib/photo", () => ({}));

import { requireAuth, redirectToPortalUnlessLabMember } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { captureProjectTemplate, instantiateProjectTemplate } from "~/lib/project-templates.server";
import { action } from "~/projects/routes/projects.hub";

async function post(fields: Record<string, string>) {
  const request = new Request("http://localhost/projects", { method: "POST", body: new URLSearchParams(fields) });
  return (await action({ request, params: {}, context: {} } as never)) as Response | { error: string };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: true, isAdmin: false } as never);
  vi.mocked(instantiateProjectTemplate).mockResolvedValue({ id: "p9" });
});

describe("a new project from a template", () => {
  it("keeps the description, status and icon from the form", async () => {
    const res = await post({
      name: "Compass",
      description: " Finds the way. ",
      status: "Paused",
      iconEmoji: "🧭",
      fromTemplateId: "tpl1",
      firstTermId: "t1",
    });
    expect(instantiateProjectTemplate).toHaveBeenCalledWith({
      templateId: "tpl1",
      name: "Compass",
      description: "Finds the way.",
      status: "Paused",
      iconEmoji: "🧭",
      createdBy: "u1",
      initialTermId: "t1",
      partnerOrgId: null,
    });
    expect((res as Response).headers.get("Location")).toBe("/projects/p9");
  });

  it("leaves the template's icon when none was picked", async () => {
    await post({ name: "Compass", description: "", iconEmoji: "", fromTemplateId: "tpl1" });
    expect(instantiateProjectTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ description: null, iconEmoji: null, status: "Active" }),
    );
  });

  it("refuses a status that doesn't exist", async () => {
    expect(await post({ name: "Compass", status: "Done", fromTemplateId: "tpl1" })).toEqual({ error: "Invalid status." });
    expect(instantiateProjectTemplate).not.toHaveBeenCalled();
  });
});

it("returns to the settings tab after saving a project as a template", async () => {
  const res = await post({ intent: "capture", projectId: "p1", templateName: "Starter" });
  expect(captureProjectTemplate).toHaveBeenCalled();
  expect((res as Response).headers.get("Location")).toBe("/projects/p1?tab=settings");
});

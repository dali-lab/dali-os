import { describe, it, expect, beforeEach, vi } from "vitest";
import { prisma } from "~/lib/db.server";
import { updateCycle } from "~/hiring/lib/cycle-update.server";
import { linkChallengeForm } from "~/hiring/lib/cycle-challenge.server";
import { resolveFilingFolder } from "~/drive/lib/drive-receivers.server";
import { resolveReferenceOptions } from "~/forms/lib/reference-sources";
import {
  createCycleApplicationForm,
  createDomainChallengeForm,
  ensureHiringTemplate,
  loadHiringForm,
} from "~/hiring/lib/application-form.server";

const mockCreateForm = vi.hoisted(() => vi.fn());
vi.mock("~/hiring/lib/cycle-update.server", () => ({ updateCycle: vi.fn() }));
vi.mock("~/hiring/lib/cycle-challenge.server", () => ({ linkChallengeForm: vi.fn(), unlinkChallengeForm: vi.fn() }));
vi.mock("~/forms/lib/form-page.server", () => ({ createForm: mockCreateForm }));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    form: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
    page: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), count: vi.fn() },
    formVersion: { create: vi.fn(), findUnique: vi.fn() },
    applicationCycle: { findUnique: vi.fn(), update: vi.fn() },
    domain: { findUnique: vi.fn() },
    cycleDomainForm: { create: vi.fn() },
  },
}));
vi.mock("~/drive/lib/drive-receivers.server", () => ({
  singletonSlot: (processType: string, folderType: string) => ({ processType, processId: "hiring", folderType }),
  resolveFilingFolder: vi.fn(async () => ({ folderId: "receiver-folder", viaReceiver: true })),
}));
vi.mock("~/forms/lib/reference-sources", () => ({
  resolveReferenceOptions: vi.fn().mockResolvedValue([{ value: "p1", label: "Project 1" }]),
}));
vi.mock("~/forms/lib/forms-data", () => ({
  safeParseJsonString: (v: unknown) => v,
}));

const mockPrisma = prisma as unknown as {
  form: {
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
  page: {
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
  };
  applicationCycle: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  domain: { findUnique: ReturnType<typeof vi.fn> };
  cycleDomainForm: { create: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  // ensureHiringTemplate cleanup path defaults: no legacy folder, empty counts.
  mockPrisma.page.findFirst.mockResolvedValue(null);
  mockPrisma.page.count.mockResolvedValue(0);
  mockPrisma.form.count.mockResolvedValue(0);
});

describe("loadHiringForm", () => {
  it("returns the latest version's questions with reference options resolved", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({
      id: "form-1",
      name: "Core application",
      versions: [
        {
          id: "fv-2",
          intro: null,
          questions: [
            { key: "q1", type: "textarea", required: true, data: { label: "Why?" } },
            { key: "q2", type: "reference", required: false, data: { label: "Project", referenceSource: "projects" } },
          ],
        },
      ],
    });

    const form = await loadHiringForm("form-1", "user-1");
    expect(form).not.toBeNull();
    expect(form!.versionId).toBe("fv-2");
    expect(form!.questions[1].data.referenceOptions).toEqual([{ value: "p1", label: "Project 1" }]);
    expect(resolveReferenceOptions).toHaveBeenCalledOnce();
  });

  it("returns null when the form has no versions", async () => {
    mockPrisma.form.findUnique.mockResolvedValue({ id: "form-1", name: "x", versions: [] });
    await expect(loadHiringForm("form-1")).resolves.toBeNull();
  });
});

describe("ensureHiringTemplate", () => {
  it("reuses the existing template through the ApplicationTemplates slot", async () => {
    mockPrisma.form.findFirst.mockResolvedValue({ id: "tmpl", versions: [{ id: "tv" }] });

    const id = await ensureHiringTemplate("actor");
    expect(id).toBe("tmpl");
    expect(resolveFilingFolder).toHaveBeenCalledWith(
      { processType: "HiringCycle", processId: "hiring", folderType: "ApplicationTemplates" },
      "actor",
    );
    expect(mockCreateForm).not.toHaveBeenCalled();
  });

  it("creates the template form in the receiver folder when none exists", async () => {
    mockPrisma.form.findFirst.mockResolvedValue(null);
    mockCreateForm.mockResolvedValue({ id: "tmpl-new" });

    const id = await ensureHiringTemplate("actor");
    expect(id).toBe("tmpl-new");
    expect(mockCreateForm.mock.calls[0][0].folderPageId).toBe("receiver-folder");
  });

  it("finds the template by templateKey regardless of the folder it sits in", async () => {
    mockPrisma.form.findFirst.mockResolvedValue({ id: "tmpl-elsewhere", versions: [{ id: "tv" }] });

    await expect(ensureHiringTemplate("actor")).resolves.toBe("tmpl-elsewhere");
    expect(mockPrisma.form.findFirst.mock.calls[0][0].where).toEqual({ templateKey: "hiring-application-template" });
    expect(mockCreateForm).not.toHaveBeenCalled();
  });

  it("stamps the templateKey on a newly created template", async () => {
    mockPrisma.form.findFirst.mockResolvedValue(null);
    mockCreateForm.mockResolvedValue({ id: "tmpl-new" });

    await ensureHiringTemplate("actor");
    expect(mockCreateForm.mock.calls[0][0].templateKey).toBe("hiring-application-template");
  });
});

describe("createCycleApplicationForm", () => {
  it("is a no-op when the cycle is already bound", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({
      id: "c1",
      name: "Fall",
      applicants: "LabMembers",
      applicationFormId: "existing-form",
    });
    await expect(createCycleApplicationForm("c1", "actor")).resolves.toBe("existing-form");
    expect(mockCreateForm).not.toHaveBeenCalled();
    expect(updateCycle).not.toHaveBeenCalled();
  });

  it("clones the template into a new Form and binds it", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({
      id: "c1",
      name: "Fall",
      applicants: "LabMembers",
      applicationFormId: null,
    });
    // ensureHiringTemplate: template already exists with a version.
    mockPrisma.page.findFirst.mockResolvedValue({ id: "folder-tmpl" });
    mockPrisma.form.findFirst.mockResolvedValue({ id: "tmpl", versions: [{ id: "tv" }] });
    mockPrisma.form.findUnique.mockResolvedValue({
      versions: [{ questions: [{ key: "q1", type: "text", required: false, data: { label: "Q" } }], intro: null }],
    });
    mockCreateForm.mockResolvedValue({ id: "new-form" });

    const request = new Request("http://x");
    const id = await createCycleApplicationForm("c1", "actor", request);
    expect(id).toBe("new-form");
    // Cloned into a Form with a v1 version…
    const created = mockCreateForm.mock.calls[0][0];
    expect(created.name).toContain("Core");
    expect(created.versions.create.versionNumber).toBe(1);
    // …and bound to the cycle.
    expect(updateCycle).toHaveBeenCalledWith({
      cycleId: "c1",
      data: { applicationFormId: "new-form" },
      actorId: "actor",
      request,
    });
  });
});

describe("createDomainChallengeForm", () => {
  it("creates a challenge Form and links it to the (cycle, domain) via CycleDomainForm", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ id: "c1", name: "Fall" });
    mockPrisma.domain.findUnique.mockResolvedValue({ id: "d1", displayName: "Design" });
    // ensureHiringTemplate: template exists with a version.
    mockPrisma.page.findFirst.mockResolvedValue({ id: "folder" });
    mockPrisma.form.findFirst.mockResolvedValue({ id: "tmpl", versions: [{ id: "tv" }] });
    mockPrisma.form.findUnique.mockResolvedValue({
      versions: [{ questions: [{ key: "q", type: "text", required: false, data: { label: "Q" } }], intro: null }],
    });
    mockCreateForm.mockResolvedValue({ id: "chal-form" });

    const id = await createDomainChallengeForm("c1", "d1", "actor");
    expect(id).toBe("chal-form");
    const created = mockCreateForm.mock.calls[0][0];
    expect(created.name).toContain("Design");
    expect(linkChallengeForm).toHaveBeenCalledWith({
      cycleId: "c1",
      domainId: "d1",
      formId: "chal-form",
      created: true,
      actorId: "actor",
      request: undefined,
    });
  });
});

describe("filing through receiver slots", () => {
  it("files the application template via the ApplicationTemplates slot", async () => {
    mockPrisma.form.findFirst.mockResolvedValue(null);
    mockCreateForm.mockResolvedValue({ id: "tmpl-new" });

    await ensureHiringTemplate("actor");

    expect(resolveFilingFolder).toHaveBeenCalledWith(
      { processType: "HiringCycle", processId: "hiring", folderType: "ApplicationTemplates" },
      "actor",
    );
    expect(mockCreateForm.mock.calls[0][0].folderPageId).toBe("receiver-folder");
  });

  it("files a cycle application form via the HiringForms slot", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({
      id: "c1",
      name: "Fall",
      applicants: "LabMembers",
      applicationFormId: null,
    });
    mockPrisma.page.findFirst.mockResolvedValue({ id: "folder-tmpl" });
    mockPrisma.form.findFirst.mockResolvedValue({ id: "tmpl", versions: [{ id: "tv" }] });
    mockPrisma.form.findUnique.mockResolvedValue({ versions: [{ questions: [], intro: null }] });
    mockCreateForm.mockResolvedValue({ id: "new-form" });

    await createCycleApplicationForm("c1", "actor");

    expect(resolveFilingFolder).toHaveBeenCalledWith(
      { processType: "HiringCycle", processId: "hiring", folderType: "HiringForms" },
      "actor",
    );
    expect(mockCreateForm.mock.calls[0][0].folderPageId).toBe("receiver-folder");
  });
});

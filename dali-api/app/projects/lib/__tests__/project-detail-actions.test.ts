import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    project: { update: vi.fn(), findUnique: vi.fn() },
    projectPartner: { findFirst: vi.fn() },
    projectDomain: { deleteMany: vi.fn(), createMany: vi.fn(), findMany: vi.fn() },
    projectDomainScope: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    domain: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ ensureProjectGroup: vi.fn() }));
vi.mock("~/lib/infra/config-save.server", () => ({ saveInfraConfig: vi.fn() }));
vi.mock("~/lib/chart-string.server", () => ({
  recordProjectChartString: vi.fn(),
  ChartStringValidationError: class extends Error {},
  PROJECT_FUNDING_TYPES: ["Grant", "Gift"],
}));
vi.mock("~/partners/lib/partner-access", () => ({
  linkProjectPartner: vi.fn(),
  unlinkProjectPartner: vi.fn(),
  updateProjectPartnerDates: vi.fn(),
}));
vi.mock("~/partners/lib/partner-renewals.server", () => ({ setTermPi: vi.fn() }));
vi.mock("../project-links.server", () => ({ saveProjectLink: vi.fn(), renameOwnLink: vi.fn(), removeProjectLink: vi.fn() }));
vi.mock("../project-terms.server", () => ({ replaceProjectTerms: vi.fn() }));

import { prisma as realPrisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { ensureProjectGroup } from "~/lib/groups.server";
import { setTermPi } from "~/partners/lib/partner-renewals.server";
import { linkProjectPartner } from "~/partners/lib/partner-access";
import { BadRequestError } from "~/lib/http-error";
import { removeProjectLink, renameOwnLink, saveProjectLink } from "../project-links.server";
import { replaceProjectTerms } from "../project-terms.server";
import { saveInfraConfig } from "~/lib/infra/config-save.server";
import { runProjectDetailAction } from "../project-detail-actions.server";

const prisma = realPrisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $transaction: ReturnType<typeof vi.fn>;
};

function run(fields: Record<string, string | string[]>, core: boolean, url = "https://dali.test/projects/p1") {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const item of Array.isArray(v) ? v : [v]) form.append(k, item);
  }
  return runProjectDetailAction({
    request: new Request(url, { method: "POST" }),
    projectId: "p1",
    userId: "u1",
    core,
    form,
  });
}

const updateData = () => prisma.project.update.mock.calls[0][0].data;

beforeEach(() => {
  vi.clearAllMocks();
  prisma.project.findUnique.mockResolvedValue({});
  prisma.projectDomain.findMany.mockResolvedValue([]);
  prisma.$transaction.mockImplementation((arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as unknown[]),
  );
});

describe("project detail action dispatch", () => {
  it.each(["scopesBulk", "domains", "terms", "visibility", "status", "recordingPolicy", "chart-string"])(
    "refuses %s for non-Core",
    async (intent) => {
      expect(await run({ intent }, false)).toEqual({
        error: "Only Core or Admin can change project settings.",
      });
      expect(prisma.project.update).not.toHaveBeenCalled();
    },
  );

  it("treats an unknown intent as the details form", async () => {
    const res = await run({ intent: "constructor", deploymentUrl: "https://x.example.edu" }, false);
    expect(res).toBeInstanceOf(Response);
    expect(updateData()).toMatchObject({ deploymentUrl: "https://x.example.edu" });
  });

  it("treats a missing intent as the details form", async () => {
    await run({ termCount: "3" }, false);
    expect(updateData()).toMatchObject({ termCount: 3 });
  });
});

describe("pi", () => {
  it("refuses non-Core", async () => {
    expect(await run({ intent: "pi", termId: "t1" }, false)).toEqual({
      error: "Only Core can set the project PI.",
    });
  });

  it("requires a term", async () => {
    expect(await run({ intent: "pi" }, true)).toEqual({ error: "Missing term." });
  });

  it("requires the PI to be a Core member", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await run({ intent: "pi", termId: "t1", piUserId: "u2" }, true)).toEqual({
      error: "A PI must be a Core member.",
    });
    expect(setTermPi).not.toHaveBeenCalled();
  });

  it("writes the PI and redirects for Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(setTermPi).mockResolvedValue(true as never);
    const res = await run({ intent: "pi", termId: "t1", piUserId: "u2" }, true);
    expect(setTermPi).toHaveBeenCalledWith({
      projectId: "p1",
      termId: "t1",
      piUserId: "u2",
      actorId: "u1",
      request: expect.any(Request),
    });
    expect((res as Response).status).toBe(302);
  });

  it("reports a term the project is not active in", async () => {
    vi.mocked(setTermPi).mockResolvedValue(false as never);
    expect(await run({ intent: "pi", termId: "t1" }, true)).toEqual({
      error: "That project is not active in that term.",
    });
  });
});

describe("infra-config intent", () => {
  it("refuses a project member who isn't Core", async () => {
    expect(await run({ intent: "infra-config", neonProjectIds: "np-other", infraEnabled: "on" }, false)).toEqual({
      error: "Only Core or Admin can change infrastructure settings.",
    });
    expect(saveInfraConfig).not.toHaveBeenCalled();
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it("saves for Core", async () => {
    vi.mocked(saveInfraConfig).mockResolvedValue({ ok: true });
    expect(await run({ intent: "infra-config", vaultwardenGroupId: "g1" }, true)).toEqual({ ok: true });
    expect(vi.mocked(saveInfraConfig).mock.calls[0][0]).toMatchObject({ projectId: "p1", userId: "u1", canLinkVault: true });
  });

  it("passes a refused save back as an error", async () => {
    vi.mocked(saveInfraConfig).mockResolvedValue({ ok: false, error: "Atlas already has np-1." });
    expect(await run({ intent: "infra-config" }, true)).toEqual({ error: "Atlas already has np-1." });
  });
});

describe("partner intents", () => {
  it("refuse non-Core", async () => {
    expect(await run({ intent: "partner-link", partnerOrgId: "o1" }, false)).toEqual({
      error: "Only Core or Admin can manage partner organizations.",
    });
    expect(linkProjectPartner).not.toHaveBeenCalled();
  });

  it("partner-link needs an organization", async () => {
    expect(await run({ intent: "partner-link" }, true)).toEqual({ error: "Select an organization." });
  });

  it("partner-end reports a missing partnership", async () => {
    prisma.projectPartner.findFirst.mockResolvedValue(null);
    expect(await run({ intent: "partner-end", projectPartnerId: "pp1" }, true)).toEqual({
      error: "Partnership not found.",
    });
  });
});

describe("chart-string", () => {
  it("requires a chart string and a term", async () => {
    expect(await run({ intent: "chart-string" }, true)).toEqual({ error: "Chart string is required." });
    expect(await run({ intent: "chart-string", chartString: "1-2-3" }, true)).toEqual({
      error: "Pick a term.",
    });
  });
});

describe("header", () => {
  it("requires a name and a valid status", async () => {
    expect(await run({ intent: "header", name: " ", status: "Active" }, false)).toEqual({
      error: "Project name is required.",
    });
    expect(await run({ intent: "header", name: "Atlas", status: "Gone" }, false)).toEqual({
      error: "Invalid status.",
    });
  });

  it("saves name, status and icon for Core, and syncs the project group", async () => {
    await run({ intent: "header", name: " Atlas ", status: "Paused", iconEmoji: "" }, true);
    expect(updateData()).toEqual({ name: "Atlas", status: "Paused", iconEmoji: null });
    expect(ensureProjectGroup).toHaveBeenCalledWith("p1", "Atlas");
  });

  it("ignores status from a non-Core member but still renames", async () => {
    expect(await run({ intent: "header", name: "Atlas", status: "Archived", iconEmoji: "x" }, false)).toBeInstanceOf(
      Response,
    );
    expect(updateData()).toEqual({ name: "Atlas", iconEmoji: "x" });
    expect(ensureProjectGroup).toHaveBeenCalledWith("p1", "Atlas");
  });

  it("replaces terms and domains only for Core and only when flagged", async () => {
    prisma.domain.findMany.mockResolvedValue([{ id: "d1" }] as never);
    await run({ intent: "header", name: "A", status: "Active", termId: ["t1"], domainId: ["d1"] }, true);
    expect(replaceProjectTerms).not.toHaveBeenCalled();
    expect(prisma.projectDomain.deleteMany).not.toHaveBeenCalled();

    await run(
      { intent: "header", name: "A", status: "Active", hasTerms: "1", hasDomains: "1", termId: ["t1"], domainId: ["d1"] },
      false,
    );
    expect(replaceProjectTerms).not.toHaveBeenCalled();

    await run(
      { intent: "header", name: "A", status: "Active", hasTerms: "1", hasDomains: "1", termId: ["t1"], domainId: ["d1"] },
      true,
    );
    expect(replaceProjectTerms).toHaveBeenCalledWith("p1", ["t1"], "u1", expect.any(Request));
    expect(prisma.projectDomain.createMany).toHaveBeenCalled();
  });
});

describe("single-field intents", () => {
  it("summary trims, joins lines and nulls blank", async () => {
    await run({ intent: "summary", summary: "  A map\n for rangers  " }, false);
    expect(updateData()).toEqual({ summary: "A map for rangers" });
    prisma.project.update.mockClear();
    await run({ intent: "summary", summary: "  " }, false);
    expect(updateData()).toEqual({ summary: null });
  });

  it("turns down a summary over 140 characters", async () => {
    expect(await run({ intent: "summary", summary: "a".repeat(141) }, false)).toEqual({
      error: "Keep the summary to 140 characters.",
    });
    expect(prisma.project.update).not.toHaveBeenCalled();
    await run({ intent: "summary", summary: "a".repeat(140) }, false);
    expect(prisma.project.update).toHaveBeenCalled();
  });

  it("sends link intents to the link writers with who is saving", async () => {
    const who = expect.objectContaining({ projectId: "p1", actorId: "u1" });
    await run({ intent: "link-save", url: "a.com", label: "A" }, false);
    expect(saveProjectLink).toHaveBeenLastCalledWith(who);
    expect(saveProjectLink).toHaveBeenLastCalledWith(expect.objectContaining({ id: null, url: "a.com", label: "A" }));
    await run({ intent: "link-save", linkId: "l1", url: "a.com", label: "A" }, false);
    expect(saveProjectLink).toHaveBeenLastCalledWith(expect.objectContaining({ id: "l1" }));
    await run({ intent: "link-rename", url: "a.com", label: "B" }, false);
    expect(renameOwnLink).toHaveBeenCalledWith(expect.objectContaining({ url: "a.com", label: "B" }));
    await run({ intent: "link-remove", linkId: "l1" }, false);
    expect(removeProjectLink).toHaveBeenCalledWith(expect.objectContaining({ projectId: "p1", id: "l1" }));
  });

  it("shows a turned-down link as an error and lets other failures through", async () => {
    vi.mocked(saveProjectLink).mockRejectedValueOnce(new BadRequestError("That link is already here."));
    expect(await run({ intent: "link-save", url: "a.com" }, false)).toEqual({ error: "That link is already here." });
    vi.mocked(saveProjectLink).mockRejectedValueOnce(new Error("db down"));
    await expect(run({ intent: "link-save", url: "a.com" }, false)).rejects.toThrow("db down");
  });

  it("update-image trims and nulls blank", async () => {
    await run({ intent: "update-image", imageUrl: "" }, false);
    expect(updateData()).toEqual({ imageUrl: null });
  });

  it("update-image saves a pattern cover string as is", async () => {
    await run({ intent: "update-image", imageUrl: "pattern:poster?c=plum" }, false);
    expect(updateData()).toEqual({ imageUrl: "pattern:poster?c=plum" });
    expect(prisma.project.update.mock.calls[0][0].where).toEqual({ id: "p1" });
  });

  it("update-image rejects an unknown pattern without writing", async () => {
    expect(await run({ intent: "update-image", imageUrl: "pattern:nope" }, true)).toEqual({
      error: "That cover style doesn't exist.",
    });
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it("update-image still takes an uploaded key and clears back to none", async () => {
    const cover = "uploads/project-images/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1.webp";
    await run({ intent: "update-image", imageUrl: cover }, false);
    expect(updateData()).toEqual({ imageUrl: cover });
    prisma.project.update.mockClear();
    await run({ intent: "update-image", imageUrl: "" }, true);
    expect(updateData()).toEqual({ imageUrl: null });
  });

  it("update-image reports a key that isn't this project's image instead of saving it", async () => {
    expect(await run({ intent: "update-image", imageUrl: "uploads/resumes/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.pdf" }, true)).toEqual({
      error: "That image wasn't uploaded for this project. Upload it again.",
    });
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it("status rejects values outside the list and saves valid ones for Core", async () => {
    expect(await run({ intent: "status", status: "Deleted" }, true)).toEqual({ error: "Invalid status." });
    await run({ intent: "status", status: "Archived" }, true);
    expect(updateData()).toEqual({ status: "Archived" });
  });

  it("visibility treats an absent checkbox as public", async () => {
    await run({ intent: "visibility" }, true);
    expect(updateData()).toEqual({ isPrivate: false });
    prisma.project.update.mockClear();
    await run({ intent: "visibility", isPrivate: "on" }, true);
    expect(updateData()).toEqual({ isPrivate: true });
  });

  it("recordingPolicy treats an absent toggle as Disabled", async () => {
    await run({ intent: "recordingPolicy" }, true);
    expect(updateData()).toEqual({ recordingPolicy: "Disabled" });
    prisma.project.update.mockClear();
    await run({ intent: "recordingPolicy", recordingAllowed: "on" }, true);
    expect(updateData()).toEqual({ recordingPolicy: "Allowed" });
  });
});

describe("scopesBulk, domains, terms", () => {
  it("scopesBulk upserts filled cells, deletes cleared ones and skips malformed keys", async () => {
    prisma.projectDomainScope.findMany.mockResolvedValue([{ domainId: "d2", termId: "t1", scope: "Old" }]);
    await run({ intent: "scopesBulk", "scope:d1:t1": " Build ", "scope:d2:t1": "", "scope:d3": "x", other: "y" }, true);
    expect(prisma.projectDomainScope.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.projectDomainScope.upsert.mock.calls[0][0]).toMatchObject({
      update: { scope: "Build", updatedById: "u1" },
    });
    expect(prisma.projectDomainScope.deleteMany).toHaveBeenCalledWith({
      where: { projectId: "p1", domainId: "d2", termId: "t1" },
    });
  });

  it("scopesBulk with no cells writes nothing", async () => {
    await run({ intent: "scopesBulk" }, true);
    expect(prisma.projectDomainScope.findMany).not.toHaveBeenCalled();
    expect(prisma.projectDomainScope.upsert).not.toHaveBeenCalled();
  });

  it("domains keeps only active domain ids", async () => {
    prisma.domain.findMany.mockResolvedValue([{ id: "d1" }] as never);
    await run({ intent: "domains", domainId: ["d1", "stale"] }, true);
    expect(prisma.domain.findMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ["d1", "stale"] }, active: true },
    });
    expect(prisma.projectDomain.createMany.mock.calls[0][0]).toMatchObject({
      data: [{ projectId: "p1", domainId: "d1" }],
    });
  });

  it("terms replaces the term set for Core", async () => {
    await run({ intent: "terms", termId: ["t1", "t2"] }, true);
    expect(replaceProjectTerms).toHaveBeenCalledWith("p1", ["t1", "t2"], "u1", expect.any(Request));
  });
});

describe("details", () => {
  it("normalizes slugs, lists and the term count for Core", async () => {
    await run(
      {
        intent: "details",
        githubTeamSlug: " My Team_X! ",
        slackChannelName: ` Proj  Chat! ${"x".repeat(100)}`,
        termCount: "",
        repoUrls: "https://github.com/dali-lab/a\n\n https://github.com/dali-lab/b.git \n",
        figmaUrls: "",
        calendarEmail: "",
        deploymentUrl: "  ",
      },
      true,
    );
    const data = updateData();
    expect(data).toMatchObject({
      githubTeamSlug: "my-team-x",
      termCount: 1,
      repoUrls: ["https://github.com/dali-lab/a", "https://github.com/dali-lab/b"],
      figmaUrls: [],
      calendarEmail: null,
      deploymentUrl: null,
    });
    expect(data.slackChannelName).toMatch(/^proj-chat-x+$/);
    expect(data.slackChannelName).toHaveLength(80);
  });

  it.each(["calendarEmail", "repoUrls", "githubTeamSlug", "slackChannelName"])(
    "refuses %s from a project member and writes nothing",
    async (field) => {
      expect(await run({ intent: "details", [field]: "x", deploymentUrl: "https://x.example.edu" }, false)).toEqual({
        error: "Only Core or Admin can change the calendar address, GitHub repos, GitHub team or Slack channel.",
      });
      expect(prisma.project.update).not.toHaveBeenCalled();
    },
  );

  it("lets a project member save the other details and leaves the Core-only ones alone", async () => {
    await run({ intent: "details", figmaUrls: "https://figma.com/x", deploymentUrl: "", termCount: "2" }, false);
    const data = updateData();
    expect(data).toMatchObject({ figmaUrls: ["https://figma.com/x"], termCount: 2 });
    for (const field of ["calendarEmail", "repoUrls", "githubTeamSlug", "slackChannelName"]) {
      expect(data).not.toHaveProperty(field);
    }
  });

  it("reports a repo outside the lab's GitHub org instead of saving", async () => {
    expect(await run({ intent: "details", repoUrls: "https://github.com/someone-else/repo" }, true)).toEqual({
      error: expect.stringContaining("can't be added"),
    });
    expect(prisma.project.update).not.toHaveBeenCalled();
  });

  it("saves the partner-visible toggle from the checkbox, for a non-Core member", async () => {
    await run({ intent: "details", deploymentUrl: "https://x.fly.dev", deploymentUrlPartnerVisible: "on" }, false);
    expect(updateData()).toMatchObject({ deploymentUrl: "https://x.fly.dev", deploymentUrlPartnerVisible: true });
  });

  it("turns the partner-visible toggle off when the checkbox is unchecked", async () => {
    await run({ intent: "details", deploymentUrl: "https://x.fly.dev" }, false);
    expect(updateData()).toMatchObject({ deploymentUrlPartnerVisible: false });
  });

  it("clears blank slugs to null", async () => {
    await run({ intent: "details", githubTeamSlug: "", slackChannelName: "" }, true);
    expect(updateData()).toMatchObject({ githubTeamSlug: null, slackChannelName: null });
  });
});

describe("where a save lands", () => {
  const landsOn = async (fields: Record<string, string>, search: string) => {
    const res = await run(fields, true, `https://dali.test/projects/p1${search}`);
    return (res as Response).headers.get("Location");
  };

  it.each([
    ["details", { intent: "details", termCount: "3" }],
    ["summary", { intent: "summary", summary: "New" }],
    ["link-save", { intent: "link-save", url: "a.com" }],
    ["status", { intent: "status", status: "Paused" }],
    ["visibility", { intent: "visibility" }],
    ["recordingPolicy", { intent: "recordingPolicy" }],
    ["header", { intent: "header", name: "Atlas", status: "Active" }],
    ["terms", { intent: "terms", termId: "t1" }],
    ["an empty scopesBulk", { intent: "scopesBulk" }],
  ])("stays on the tab the form was on after %s", async (_name, fields) => {
    expect(await landsOn(fields as Record<string, string>, "?tab=settings")).toBe("/projects/p1?tab=settings");
  });

  it("goes to the plain page from the plain page", async () => {
    expect(await landsOn({ intent: "visibility" }, "")).toBe("/projects/p1");
  });

  it("drops setup errors that were already shown", async () => {
    expect(await landsOn({ intent: "visibility" }, "?tab=overview&infraErrors=No+bucket")).toBe("/projects/p1?tab=overview");
  });
});

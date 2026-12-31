import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { project: { update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() }, $transaction: vi.fn() },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../project-about.server", () => ({ pushDescriptionToAbout: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ ensureProjectGroup: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { pushDescriptionToAbout } from "../project-about.server";
import { ensureProjectGroup } from "~/lib/groups.server";
import {
  linesToList,
  normalizeGithubTeamSlug,
  normalizeSlackChannelName,
  normalizeTermCount,
  updateProjectSettings,
  type ProjectSettingsPatch,
} from "../project-settings.server";

const update = prisma.project.update as unknown as ReturnType<typeof vi.fn>;

const findUnique = prisma.project.findUnique as unknown as ReturnType<typeof vi.fn>;
const request = new Request("http://x");

const save = (patch: ProjectSettingsPatch, isCore = true) =>
  updateProjectSettings({ projectId: "p1", actorId: "u1", isCore, patch, request });

beforeEach(() => {
  vi.clearAllMocks();
  findUnique.mockResolvedValue({});
  (prisma.$transaction as unknown as ReturnType<typeof vi.fn>).mockImplementation((fn: (tx: unknown) => unknown) =>
    fn(prisma),
  );
});

describe("normalizers", () => {
  it("normalizes a GitHub team slug", () => {
    expect(normalizeGithubTeamSlug("  My Cool_Team! ")).toBe("my-cool-team");
    expect(normalizeGithubTeamSlug("  ")).toBeNull();
  });

  it("normalizes a Slack channel name to 80 characters", () => {
    expect(normalizeSlackChannelName(" Proj  Chat! ")).toBe("proj-chat");
    expect(normalizeSlackChannelName("a".repeat(100))).toHaveLength(80);
    expect(normalizeSlackChannelName("")).toBeNull();
  });

  it("splits lines and drops blanks", () => {
    expect(linesToList("a\n\n b \n")).toEqual(["a", "b"]);
  });

  it("clamps the term count to at least 1", () => {
    expect(normalizeTermCount(0)).toBe(1);
    expect(normalizeTermCount(NaN)).toBe(1);
    expect(normalizeTermCount(2.9)).toBe(2);
  });
});

describe("updateProjectSettings integration fields", () => {
  it("stores the Slack channel id, group email, meeting-note template and write-up page, blank clearing to null", async () => {
    await save({
      slackChannelId: "C1",
      teamGroupEmail: "team@example.edu",
      meetingNoteTemplateId: "pg1",
      publicWriteupPageId: "",
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: {
        slackChannelId: "C1",
        teamGroupEmail: "team@example.edu",
        meetingNoteTemplateId: "pg1",
        publicWriteupPageId: null,
      },
    });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "project.updated",
      data: { fields: ["slackChannelId", "teamGroupEmail", "meetingNoteTemplateId", "publicWriteupPageId"] },
    });
  });

  it("only clears the template binding when the guard page still holds it", async () => {
    const updateMany = prisma.project.updateMany as unknown as ReturnType<typeof vi.fn>;
    findUnique.mockResolvedValue({ meetingNoteTemplateId: "pg1" });
    updateMany.mockResolvedValue({ count: 1 });
    await updateProjectSettings({
      projectId: "p1",
      actorId: "u1",
      isCore: false,
      patch: { meetingNoteTemplateId: "" },
      onlyIfMeetingNoteTemplateId: "pg1",
    });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "p1", meetingNoteTemplateId: "pg1" },
      data: { meetingNoteTemplateId: null },
    });
    expect(update).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);

    vi.mocked(emit).mockClear();
    updateMany.mockResolvedValue({ count: 0 });
    await updateProjectSettings({
      projectId: "p1",
      actorId: "u1",
      isCore: false,
      patch: { meetingNoteTemplateId: "" },
      onlyIfMeetingNoteTemplateId: "other",
    });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("updateProjectSettings", () => {
  it.each([true, false])("writes deploymentUrlPartnerVisible=%s for a non-Core project member", async (visible) => {
    await save({ deploymentUrlPartnerVisible: visible }, false);
    expect(update).toHaveBeenCalledWith({ where: { id: "p1" }, data: { deploymentUrlPartnerVisible: visible } });
  });

  it("leaves deploymentUrlPartnerVisible alone when the patch omits it", async () => {
    await save({ deploymentUrl: "https://x.fly.dev" });
    expect(update.mock.calls[0][0].data).not.toHaveProperty("deploymentUrlPartnerVisible");
  });

  it.each([
    { status: "Archived" },
    { isPrivate: true },
    { recordingPolicy: "Disabled" as const },
    { calendarEmail: "someone@dali.dartmouth.edu" },
    { repoUrls: ["https://github.com/dali-lab/dali-os"] },
    { repoUrls: [] },
    { githubTeamSlug: "owners" },
    { slackChannelName: "general" },
    { slackChannelId: "C123" },
    { teamGroupEmail: "all@dali.dartmouth.edu" },
  ])("refuses %j for a non-Core caller", async (patch) => {
    await expect(save(patch, false)).rejects.toMatchObject({ status: 403 });
    expect(update).not.toHaveBeenCalled();
  });

  it("lets Core set the Core-only fields", async () => {
    await save({ status: "Paused", isPrivate: false, recordingPolicy: "Allowed" });
    expect(update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { status: "Paused", isPrivate: false, recordingPolicy: "Allowed" },
    });
  });

  it("lets a non-Core caller edit the other fields", async () => {
    await save({ description: " hi ", termCount: 0, figmaUrls: [" a ", ""] }, false);
    expect(update.mock.calls[0][0].data).toEqual({ description: "hi", termCount: 1, figmaUrls: ["a"] });
  });
});

describe("updateProjectSettings integration targets", () => {
  const KEYS = ["GITHUB_ORG", "GITHUB_ALLOWED_REPO_ORGS", "GITHUB_PROTECTED_REPOS", "GITHUB_PROTECTED_TEAMS"];
  beforeEach(() => {
    for (const k of KEYS) delete process.env[k];
    process.env.GITHUB_ORG = "dali-lab";
  });

  it("stores repos in the lab's GitHub org as canonical https links, once each", async () => {
    await save({ repoUrls: [" https://github.com/dali-lab/trail-map.git ", "https://github.com/Dali-Lab/api/", "https://github.com/dali-lab/trail-map"] });
    expect(update.mock.calls[0][0].data.repoUrls).toEqual(["https://github.com/dali-lab/trail-map", "https://github.com/Dali-Lab/api"]);
  });

  it("accepts another organization once it is on the allowed list", async () => {
    process.env.GITHUB_ALLOWED_REPO_ORGS = "partner-org, other";
    await save({ repoUrls: ["https://github.com/partner-org/app"] });
    expect(update.mock.calls[0][0].data.repoUrls).toEqual(["https://github.com/partner-org/app"]);
  });

  it.each([
    ["another organization", "https://github.com/someone-else/repo"],
    ["a bare owner/repo slug", "dali-lab/trail-map"],
    ["plain http", "http://github.com/dali-lab/trail-map"],
    ["another host", "https://github.com.evil.example/dali-lab/trail-map"],
    ["a host that only looks like GitHub", "https://evil.example/dali-lab/trail-map"],
    ["a path beyond the repo", "https://github.com/dali-lab/trail-map/../../other-org/x"],
    ["an ssh remote", "git@github.com:dali-lab/trail-map.git"],
  ])("refuses a new repo that is %s", async (_what, url) => {
    await expect(save({ repoUrls: [url] })).rejects.toMatchObject({ status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses a protected repo", async () => {
    process.env.GITHUB_PROTECTED_REPOS = "dali-lab/dali-os";
    await expect(save({ repoUrls: ["https://github.com/dali-lab/DALI-OS"] })).rejects.toMatchObject({ status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("keeps an entry the project already had, so older records don't block a save", async () => {
    findUnique.mockResolvedValue({ repoUrls: ["partner/legacy"] });
    await save({ repoUrls: ["partner/legacy", "https://github.com/dali-lab/new"] });
    expect(update.mock.calls[0][0].data.repoUrls).toEqual(["partner/legacy", "https://github.com/dali-lab/new"]);
  });

  it("refuses a protected GitHub team and a slug with nothing GitHub accepts", async () => {
    process.env.GITHUB_PROTECTED_TEAMS = "owners";
    await expect(save({ githubTeamSlug: "Owners" })).rejects.toMatchObject({ status: 400 });
    await expect(save({ githubTeamSlug: "!!!" })).rejects.toMatchObject({ status: 400 });
    await expect(save({ githubTeamSlug: "a".repeat(101) })).rejects.toMatchObject({ status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses a Slack channel name with nothing Slack accepts, and a calendar address that isn't an email", async () => {
    await expect(save({ slackChannelName: "!!!" })).rejects.toMatchObject({ status: 400 });
    await expect(save({ calendarEmail: "not an address" })).rejects.toMatchObject({ status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("lets Core set and clear the team, channel and calendar address", async () => {
    await save({ githubTeamSlug: "Trail Map", slackChannelName: "Trail Map", calendarEmail: " trail@dali.dartmouth.edu " });
    expect(update.mock.calls[0][0].data).toEqual({
      githubTeamSlug: "trail-map",
      slackChannelName: "trail-map",
      calendarEmail: "trail@dali.dartmouth.edu",
    });
    await save({ githubTeamSlug: "", slackChannelName: "", calendarEmail: "" });
    expect(update.mock.calls[1][0].data).toEqual({ githubTeamSlug: null, slackChannelName: null, calendarEmail: null });
  });

  it("rejects an invalid status", async () => {
    await expect(save({ status: "Deleted" })).rejects.toMatchObject({ status: 400 });
  });

  it("rejects a blank name and an empty patch", async () => {
    await expect(save({ name: "  " })).rejects.toMatchObject({ status: 400 });
    await expect(save({})).rejects.toMatchObject({ status: 400 });
    await expect(save({ description: undefined })).rejects.toMatchObject({ status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("syncs the project group on rename only", async () => {
    await save({ name: " Atlas " }, false);
    expect(ensureProjectGroup).toHaveBeenCalledWith("p1", "Atlas");
    vi.mocked(ensureProjectGroup).mockClear();
    await save({ description: "x" }, false);
    expect(ensureProjectGroup).not.toHaveBeenCalled();
  });
});

describe("updateProjectSettings events", () => {
  const actor = { kind: "member", userId: "u1" };

  it("emits project.updated with only the fields whose value changed", async () => {
    findUnique.mockResolvedValue({ name: "Atlas", description: "old" });
    await save({ name: "Atlas", description: "new" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "project.updated",
      entityId: "p1",
      actor,
      data: { fields: ["description"] },
      request,
    });
  });

  it("emits project.status.changed separately, with the old and new status", async () => {
    findUnique.mockResolvedValue({ status: "Active", name: "Atlas" });
    await save({ status: "Paused", name: "Atlas 2" });
    expect(vi.mocked(emit).mock.calls.map((c) => c[1])).toEqual([
      { type: "project.updated", entityId: "p1", actor, data: { fields: ["name"] }, request },
      { type: "project.status.changed", entityId: "p1", actor, data: { from: "Active", to: "Paused" }, request },
    ]);
  });

  it("emits nothing when no value changed", async () => {
    findUnique.mockResolvedValue({ status: "Active", description: "same" });
    await save({ status: "Active", description: "same" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing and skips the group sync when the write throws", async () => {
    update.mockRejectedValueOnce(new Error("db down"));
    await expect(save({ name: "Atlas" })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
    expect(ensureProjectGroup).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    const tx = { project: { update: vi.fn() } };
    await updateProjectSettings(
      { projectId: "p1", actorId: "u1", isCore: true, patch: { description: "x" } },
      tx as never,
    );
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(tx.project.update).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "project.updated" }));
  });

  describe("cover image", () => {
    const mine = "uploads/project-images/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1.webp";

    it.each([mine, "uploads/project-images/p1/thumbs/x.webp", "pattern:poster?c=plum", "https://example.com/a.png", ""])(
      "saves %j",
      async (imageUrl) => {
        await save({ imageUrl });
        expect(prisma.project.update).toHaveBeenCalledOnce();
      },
    );

    it.each([
      "uploads/project-images/p2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.webp",
      "uploads/resumes/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.pdf",
      "uploads/payroll-imports/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-timesheet.csv",
      "uploads/avatars/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.webp",
      "uploads/project-files/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-deck.pdf",
      "uploads/project-images/p1/../../resumes/u2/cv.pdf",
      "uploads/project-images/p1/a/b/c.png",
    ])("refuses the stored key %s, which isn't this project's image", async (imageUrl) => {
      await expect(save({ imageUrl })).rejects.toThrow("That image wasn't uploaded for this project");
      expect(prisma.project.update).not.toHaveBeenCalled();
      expect(emit).not.toHaveBeenCalled();
    });

    it("keeps a cover the project already has, wherever it lives", async () => {
      findUnique.mockResolvedValue({ imageUrl: "uploads/legacy/cover.png" });
      await save({ imageUrl: "uploads/legacy/cover.png" });
      expect(prisma.project.update).toHaveBeenCalledOnce();
    });
  });
});

describe("the About section", () => {
  it("follows a description that changed, and nothing else", async () => {
    findUnique.mockResolvedValue({ description: "Old", summary: null });
    await save({ description: "New" });
    await vi.waitFor(() => expect(pushDescriptionToAbout).toHaveBeenCalledExactlyOnceWith("p1", "New", "u1"));
    await save({ description: "Old" });
    await save({ summary: "Line" });
    await new Promise((r) => setTimeout(r, 0));
    expect(pushDescriptionToAbout).toHaveBeenCalledOnce();
  });

  it("doesn't fail the save when it can't be updated", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(pushDescriptionToAbout).mockRejectedValueOnce(new Error("offline"));
    await expect(save({ description: "New" })).resolves.toBeUndefined();
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    log.mockRestore();
  });
});

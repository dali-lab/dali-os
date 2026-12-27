import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: { findMany: vi.fn() },
  alumniInvite: { findMany: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("../alumni-invite.server", () => ({ sendLaunchInvite: vi.fn(), queueFreshInvite: vi.fn() }));
vi.mock("~/email/lib/templates.server", () => ({ renderEmailTemplate: vi.fn() }));

import { renderEmailTemplate } from "~/email/lib/templates.server";
import { queueFreshInvite, sendLaunchInvite } from "../alumni-invite.server";
import {
  INVITE_CHUNK_SIZE,
  alumContactAddress,
  inviteAddress,
  isDartmouthAddress,
  loadAlumni,
  normalizeBatchName,
  planLaunch,
  previewInviteBatch,
  resolveInviteTemplate,
  sendInviteChunk,
  sendNewLink,
  sendNewLinks,
  setAlumniBatch,
  type LaunchCandidate,
} from "../alumni-invite-batch.server";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const person = (id: string, over: Partial<LaunchCandidate> = {}): LaunchCandidate => ({
  id,
  firstName: id,
  email: `${id}@dartmouth.edu`,
  daliEmail: `${id}@dali.dartmouth.edu`,
  personalEmail: null,
  ...over,
});

const NOW = new Date("2026-12-01T12:00:00Z");
const day = (d: string) => new Date(`${d}T12:00:00Z`);

function dbUser(id: string, over: Record<string, unknown> = {}) {
  return {
    ...person(id, { personalEmail: `${id}@example.edu` }),
    lastName: "Test",
    classYear: 2024,
    alumniOnboardedAt: null,
    lastActiveAt: null,
    alumniInvites: [],
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  db.alumniInvite.findMany.mockResolvedValue([]);
  vi.mocked(sendLaunchInvite).mockResolvedValue({ queued: true });
  vi.mocked(queueFreshInvite).mockResolvedValue(true);
  vi.mocked(renderEmailTemplate).mockResolvedValue({ subject: "Join DALI OS", html: "<p>Hi Ada</p>" } as never);
});

describe("inviteAddress", () => {
  it("prefers the personal email, then the work address, then the login email, normalized", () => {
    expect(inviteAddress(person("a", { personalEmail: " Ada@Example.com " }))).toBe("ada@example.com");
    expect(inviteAddress(person("a"))).toBe("a@dali.dartmouth.edu");
    expect(inviteAddress(person("a", { daliEmail: null }))).toBe("a@dartmouth.edu");
    expect(inviteAddress(person("a", { daliEmail: "", email: null }))).toBeNull();
  });
});

describe("isDartmouthAddress", () => {
  it("matches Dartmouth and DALI Dartmouth addresses in any case, and nothing else", () => {
    expect(isDartmouthAddress("ada@dartmouth.edu")).toBe(true);
    expect(isDartmouthAddress(" Ada@DALI.Dartmouth.edu ")).toBe(true);
    expect(isDartmouthAddress("ada@alum.dartmouth.org")).toBe(false);
    expect(isDartmouthAddress("ada@example.edu")).toBe(false);
    expect(isDartmouthAddress("ada@notdartmouth.edu")).toBe(false);
    expect(isDartmouthAddress(null)).toBe(false);
  });
});

describe("alumContactAddress", () => {
  const base = { ...person("a", { personalEmail: "p@example.edu", email: "login@example.org" }), alumniOnboardedAt: null, hasUsedInvite: false };

  it("uses the login email once the alum onboarded", () => {
    expect(alumContactAddress({ ...base, alumniOnboardedAt: NOW })).toBe("login@example.org");
  });

  it("uses the login email once an invite was used, since redeeming sets it", () => {
    expect(alumContactAddress({ ...base, hasUsedInvite: true })).toBe("login@example.org");
  });

  it("otherwise follows the invite order: personal, then dali, then login", () => {
    expect(alumContactAddress(base)).toBe("p@example.edu");
    expect(alumContactAddress({ ...base, personalEmail: null })).toBe("a@dali.dartmouth.edu");
    expect(alumContactAddress({ ...base, personalEmail: null, daliEmail: null })).toBe("login@example.org");
  });

  it("falls back to the invite order when an onboarded alum has no login email", () => {
    expect(alumContactAddress({ ...base, alumniOnboardedAt: NOW, email: null })).toBe("p@example.edu");
  });

  it("is null with no address at all", () => {
    expect(alumContactAddress({ ...base, personalEmail: null, daliEmail: null, email: null })).toBeNull();
  });
});

describe("planLaunch", () => {
  const none = { only: null, limit: null };

  it("skips people already invited in the batch and people with no address", () => {
    const plan = planLaunch([person("a"), person("b"), person("c", { email: null, daliEmail: null })], new Set(["a"]), none);
    expect(plan.targets.map((t) => t.userId)).toEqual(["b"]);
    expect(plan.alreadyInvited).toBe(1);
    expect(plan.noAddress).toEqual(["c"]);
  });

  it("lists who has no personal email", () => {
    const plan = planLaunch([person("a", { personalEmail: "a@example.com" }), person("b")], new Set(), none);
    expect(plan.withoutPersonal).toEqual(["b"]);
    expect(plan.targets).toHaveLength(2);
  });

  it("narrows to --only ids and caps with --limit after skipping", () => {
    const people = [person("a"), person("b"), person("c")];
    expect(planLaunch(people, new Set(), { only: ["b", "c"], limit: null }).targets.map((t) => t.userId)).toEqual(["b", "c"]);
    expect(planLaunch(people, new Set(["a"]), { only: null, limit: 1 }).targets.map((t) => t.userId)).toEqual(["b"]);
  });

  it("is idempotent: planning again after a batch was sent yields nothing", () => {
    const people = [person("a"), person("b")];
    const first = planLaunch(people, new Set(), none);
    const second = planLaunch(people, new Set(first.targets.map((t) => t.userId)), none);
    expect(second.targets).toEqual([]);
  });

  describe("Dartmouth-only addresses", () => {
    const people = [person("a", { personalEmail: "a@example.edu" }), person("b"), person("c", { personalEmail: null, daliEmail: null, email: "c@example.org" })];

    it("reports who resolves to a Dartmouth address and keeps them by default", () => {
      const plan = planLaunch(people, new Set(), none);
      expect(plan.dartmouthOnly).toEqual(["b"]);
      expect(plan.targets.map((t) => t.userId)).toEqual(["a", "b", "c"]);
    });

    it("leaves them out when the switch is off, still reporting them", () => {
      const plan = planLaunch(people, new Set(), { ...none, includeDartmouthOnly: false });
      expect(plan.dartmouthOnly).toEqual(["b"]);
      expect(plan.targets.map((t) => t.userId)).toEqual(["a", "c"]);
    });
  });
});

describe("normalizeBatchName and resolveInviteTemplate", () => {
  it("trims the batch and rejects blank, long and non-string names", () => {
    expect(normalizeBatchName("  2026-11 ")).toBe("2026-11");
    expect(normalizeBatchName("   ")).toBeNull();
    expect(normalizeBatchName("x".repeat(81))).toBeNull();
    expect(normalizeBatchName(5)).toBeNull();
  });

  it("defaults to the launch template and rejects unknown or link-less templates", () => {
    expect(resolveInviteTemplate(undefined)).toBe("alumni.invite");
    expect(resolveInviteTemplate("nope")).toBeNull();
    expect(resolveInviteTemplate("forms.receipt")).toBeNull();
    expect(resolveInviteTemplate(3)).toBeNull();
  });
});

describe("loadAlumni", () => {
  it("reads Alumni only, derives each stage and orders invites oldest first", async () => {
    db.user.findMany.mockResolvedValue([
      dbUser("a"),
      dbUser("b", { alumniInvites: [{ createdAt: day("2026-11-20"), usedAt: null, expiresAt: day("2026-12-20"), batch: "b1", sentTo: "b@example.edu" }] }),
    ]);
    const rows = await loadAlumni({ now: NOW, userIds: ["a", "b"] });
    expect(rows.map((r) => [r.id, r.stage])).toEqual([["a", "notInvited"], ["b", "invited"]]);
    expect(db.user.findMany.mock.calls[0]![0].where).toEqual({ membershipStatus: "Alumni", id: { in: ["a", "b"] } });
    expect(db.user.findMany.mock.calls[0]![0].select.alumniInvites.orderBy).toEqual({ createdAt: "asc" });
  });

  it("reads the whole roster with no ids", async () => {
    db.user.findMany.mockResolvedValue([]);
    await loadAlumni();
    expect(db.user.findMany.mock.calls[0]![0].where).toEqual({ membershipStatus: "Alumni" });
  });
});

describe("previewInviteBatch", () => {
  const args = { userIds: ["a", "b", "c", "d"], batch: "2026-12", includeDartmouthOnly: false };

  beforeEach(() => {
    db.user.findMany.mockResolvedValue([
      dbUser("a"),
      dbUser("b", { personalEmail: null, daliEmail: "b@dali.dartmouth.edu" }),
      dbUser("c", { personalEmail: null, daliEmail: null, email: null }),
      dbUser("d", { alumniInvites: [{ createdAt: day("2026-11-20"), usedAt: null, expiresAt: day("2026-12-20"), batch: "x", sentTo: "d@example.edu" }] }),
    ]);
  });

  it("splits counts into personal and Dartmouth-only and counts the send with the switch off", async () => {
    const preview = await previewInviteBatch(args);
    expect(preview).toMatchObject({ eligible: 3, personal: 1, dartmouthOnly: 1, noAddress: 1, alreadyInvited: 0, toSend: 1, skippedNotInvitable: 1 });
  });

  it("includes the Dartmouth-only rows in the send once the switch is on", async () => {
    expect((await previewInviteBatch({ ...args, includeDartmouthOnly: true })).toSend).toBe(2);
  });

  it("counts people already invited in this batch", async () => {
    db.alumniInvite.findMany.mockResolvedValue([{ userId: "a" }]);
    const preview = await previewInviteBatch({ ...args, includeDartmouthOnly: true });
    expect(preview).toMatchObject({ alreadyInvited: 1, toSend: 1 });
  });

  it("returns the rendered template's subject and plain text", async () => {
    const preview = await previewInviteBatch(args);
    expect(preview.subject).toBe("Join DALI OS");
    expect(preview.bodyText).toContain("Hi Ada");
  });

  it("sends nothing and writes nothing", async () => {
    await previewInviteBatch(args);
    expect(sendLaunchInvite).not.toHaveBeenCalled();
  });
});

describe("sendInviteChunk", () => {
  const args = { userIds: ["a", "b", "c"], batch: "2026-12", includeDartmouthOnly: false };

  beforeEach(() => {
    db.user.findMany.mockResolvedValue([
      dbUser("a"),
      dbUser("b", { personalEmail: null, daliEmail: "b@dali.dartmouth.edu" }),
      dbUser("c", { alumniOnboardedAt: NOW }),
    ]);
  });

  it("queues one invite per personal-address target in the batch and reports what it skipped", async () => {
    const result = await sendInviteChunk(args);
    expect(sendLaunchInvite).toHaveBeenCalledTimes(1);
    expect(sendLaunchInvite).toHaveBeenCalledWith({
      userId: "a",
      firstName: "a",
      address: "a@example.edu",
      batch: "2026-12",
      templateKey: "alumni.invite",
    });
    expect(result).toEqual({ queued: 1, noAddress: 0, dartmouthOnlySkipped: 1, alreadyInvited: 0, notInvitable: 1 });
  });

  it("invites Dartmouth-only alumni when the switch is on", async () => {
    const result = await sendInviteChunk({ ...args, includeDartmouthOnly: true });
    expect(vi.mocked(sendLaunchInvite).mock.calls.map((c) => c[0].userId)).toEqual(["a", "b"]);
    expect(result.dartmouthOnlySkipped).toBe(0);
  });

  it("does not count an invite the outbox deduplicated", async () => {
    vi.mocked(sendLaunchInvite).mockResolvedValue({ queued: false });
    expect((await sendInviteChunk(args)).queued).toBe(0);
  });

  it("skips alumni already invited in this batch", async () => {
    db.alumniInvite.findMany.mockResolvedValue([{ userId: "a" }]);
    const result = await sendInviteChunk(args);
    expect(sendLaunchInvite).not.toHaveBeenCalled();
    expect(result.alreadyInvited).toBe(1);
  });

  it("refuses more than one chunk of ids", async () => {
    const ids = Array.from({ length: INVITE_CHUNK_SIZE + 1 }, (_, i) => `u${i}`);
    await expect(sendInviteChunk({ ...args, userIds: ids })).rejects.toThrow("at most 100");
    expect(db.user.findMany).not.toHaveBeenCalled();
  });
});

describe("sendNewLink", () => {
  const sent = { createdAt: day("2026-10-01"), usedAt: null, expiresAt: day("2026-10-10"), batch: "2026-10", sentTo: "a@example.edu" };

  it("sends a fresh link to the last invite's address in its batch for an expired row", async () => {
    db.user.findMany.mockResolvedValue([dbUser("a", { alumniInvites: [sent] })]);
    expect(await sendNewLink("a")).toEqual({ ok: true });
    expect(queueFreshInvite).toHaveBeenCalledWith({ userId: "a", sentTo: "a@example.edu", batch: "2026-10" });
  });

  it("also covers a used-but-not-onboarded row", async () => {
    db.user.findMany.mockResolvedValue([dbUser("a", { alumniInvites: [{ ...sent, usedAt: day("2026-10-02"), expiresAt: day("2027-01-01") }] })]);
    expect(await sendNewLink("a")).toEqual({ ok: true });
  });

  it.each([
    ["not invited", []],
    ["invited with a live link", [{ ...sent, expiresAt: day("2027-01-01") }]],
  ])("refuses a %s row", async (_n, invites) => {
    db.user.findMany.mockResolvedValue([dbUser("a", { alumniInvites: invites })]);
    expect(await sendNewLink("a")).toEqual({ ok: false, reason: "not-eligible" });
    expect(queueFreshInvite).not.toHaveBeenCalled();
  });

  it("refuses an onboarded alum and an unknown id", async () => {
    db.user.findMany.mockResolvedValue([dbUser("a", { alumniOnboardedAt: NOW, alumniInvites: [sent] })]);
    expect(await sendNewLink("a")).toEqual({ ok: false, reason: "not-eligible" });
    db.user.findMany.mockResolvedValue([]);
    expect(await sendNewLink("zz")).toEqual({ ok: false, reason: "not-eligible" });
  });

  it("reports the cooldown when a link went out in the last ten minutes", async () => {
    db.user.findMany.mockResolvedValue([dbUser("a", { alumniInvites: [sent] })]);
    vi.mocked(queueFreshInvite).mockResolvedValue(false);
    expect(await sendNewLink("a")).toEqual({ ok: false, reason: "cooldown" });
  });

  it("tallies a mixed batch of new links", async () => {
    db.user.findMany.mockResolvedValue([
      dbUser("a", { alumniInvites: [sent] }),
      dbUser("b", { alumniInvites: [sent] }),
      dbUser("c"),
    ]);
    vi.mocked(queueFreshInvite).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await sendNewLinks(["a", "b", "c", "gone"])).toEqual({ queued: 1, cooldown: 1, notEligible: 2 });
  });
});

describe("setAlumniBatch", () => {
  it("renames the batch on each selected alum's latest invite only", async () => {
    db.user.findMany.mockResolvedValue([dbUser("a"), dbUser("b")]);
    db.alumniInvite.findMany.mockResolvedValue([{ id: "i1" }]);
    db.alumniInvite.updateMany.mockResolvedValue({ count: 1 });
    expect(await setAlumniBatch(["a", "b"], "Spring")).toBe(1);
    expect(db.alumniInvite.findMany.mock.calls[0]![0]).toMatchObject({
      where: { userId: { in: ["a", "b"] } },
      orderBy: { createdAt: "desc" },
      distinct: ["userId"],
    });
    expect(db.alumniInvite.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["i1"] } }, data: { batch: "Spring" } });
  });

  it("writes nothing when no selected alum has an invite", async () => {
    db.user.findMany.mockResolvedValue([dbUser("a")]);
    db.alumniInvite.findMany.mockResolvedValue([]);
    expect(await setAlumniBatch(["a"], "Spring")).toBe(0);
    expect(db.alumniInvite.updateMany).not.toHaveBeenCalled();
  });
});

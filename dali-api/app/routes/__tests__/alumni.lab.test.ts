import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn(async () => true) }));
vi.mock("~/alumni/lib/alumni-game.server", () => ({ loadQuestState: vi.fn() }));
vi.mock("~/alumni/lib/alumni-onboarding.server", () => ({ loadWorthALook: vi.fn() }));
vi.mock("~/members/lib/contact-email.server", () => ({ pendingContactCode: vi.fn(async () => null) }));
vi.mock("~/components/alumni-game/LabSceneView", () => ({ LabSceneView: () => null }));
vi.mock("~/lib/activities.server", () => ({ resolveActiveActivitiesForUser: vi.fn(async () => []) }));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { pendingContactCode } from "~/members/lib/contact-email.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { loadQuestState } from "~/alumni/lib/alumni-game.server";
import { loadWorthALook } from "~/alumni/lib/alumni-onboarding.server";
import { DEFAULT_AVATAR } from "~/components/alumni-game/pixel-avatar";
import { resolveActiveActivitiesForUser } from "~/lib/activities.server";
import { loader } from "../alumni.lab";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", firstName: "Ada" } } as never);
  db.pixelAvatar.findUnique.mockResolvedValue({
    skinTone: "tan",
    eyeColor: "green",
    hairColor: "blonde",
    hairstyle: "wavy",
    questAcceptedAt: null,
  });
  db.alumniChatMessage.findMany.mockResolvedValue([]);
  vi.mocked(loadQuestState).mockResolvedValue({ profile: {}, ctx: {} } as never);
  vi.mocked(loadWorthALook).mockResolvedValue({ connect: { title: "Alumni in Boston", detail: "x" }, peers: { detail: "y", to: "/community" } });
});

const load = () => loader({ request: new Request("https://os.example/alumni/lab") } as never) as Promise<any>;

describe("alumni lab loader", () => {
  it("hands the lab the hunts live for this member, resolved for the lab's path", async () => {
    const roles = { isLabMember: true, hasAlumniView: true };
    vi.mocked(readOnlyRoles).mockResolvedValue(roles as never);
    const hunt = { id: "h1", kind: "scavenger_hunt", overlay: { spots: ["pixel-fridge"] } };
    vi.mocked(resolveActiveActivitiesForUser).mockResolvedValueOnce([hunt] as never);
    expect((await load()).activeActivities).toEqual([hunt]);
    expect(resolveActiveActivitiesForUser).toHaveBeenCalledWith("u1", roles, expect.any(Date), "/alumni/lab");
  });

  it("loads the saved face, and the default face for one no longer sold", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    const row = { skinTone: "tan", eyeColor: "green", hairColor: "blonde", hairstyle: "wavy", outfit: "dali", item: "none", questAcceptedAt: null };
    db.pixelAvatar.findUnique.mockResolvedValueOnce({ ...row, face: "money" } as never);
    expect((await load()).avatar.face).toBe("money");
    db.pixelAvatar.findUnique.mockResolvedValueOnce({ ...row, face: "retired" } as never);
    expect((await load()).avatar.face).toBe("default");
  });

  it("loads the saved shoes, and navy sneakers for shoes no longer sold", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    const row = { skinTone: "tan", eyeColor: "green", hairColor: "blonde", hairstyle: "wavy", outfit: "dali", item: "none", questAcceptedAt: null };
    db.pixelAvatar.findUnique.mockResolvedValueOnce({ ...row, shoes: "brownboots" } as never);
    expect((await load()).avatar.shoes).toBe("brownboots");
    expect(db.pixelAvatar.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ select: expect.objectContaining({ shoes: true }) }));
    db.pixelAvatar.findUnique.mockResolvedValueOnce({ ...row, shoes: "clogs" } as never);
    expect((await load()).avatar.shoes).toBe("sneakers");
  });

  it("loads the newest 200 chat messages and hands them over oldest first", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    db.alumniChatMessage.findMany.mockResolvedValueOnce([
      { from: "tim", text: "newest" },
      { from: "you", text: "older" },
    ]);
    const { chatLog } = await load();
    expect(db.alumniChatMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 200 }),
    );
    expect(chatLog).toEqual([
      { from: "you", text: "older" },
      { from: "tim", text: "newest" },
    ]);
  });

  it("gives an alum the alumni quest", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    expect((await load()).alumni).toBe(true);
  });

  it("tells the lab whether Lorie's store guide is done", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    expect((await load()).guideDone).toBe(false);
    expect(db.pixelAvatar.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ select: expect.objectContaining({ guideDoneAt: true }) }));
  });

  it("passes a code that is still waiting to be entered to the phone", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    vi.mocked(pendingContactCode).mockResolvedValueOnce("ada@new.com");
    expect((await load()).questCtx.pendingEmailCode).toBe("ada@new.com");
    expect(pendingContactCode).toHaveBeenCalledWith("u1");
  });

  it("gives a Core member, admin or student the member quest", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: false } as never);
    const data = await load();
    expect(data.alumni).toBe(false);
    expect(data.userId).toBe("u1");
  });

  it("sends a current member home while the pixel lab isn't open to members", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: false } as never);
    vi.mocked(isFeatureEnabled).mockResolvedValueOnce(false);
    const res = (await load()) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });

  it("redirects someone who is neither a lab member nor an alum", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: false, hasAlumniView: false } as never);
    expect(((await load()) as Response).status).toBe(302);
  });

  it("hands an alum the worth a look data for Tim's wrap-up, and others none", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
    expect((await load()).worthALook.connect.title).toBe("Alumni in Boston");
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: false } as never);
    expect((await load()).worthALook).toBeNull();
    expect(loadWorthALook).toHaveBeenCalledTimes(1);
  });

  describe("an alum with no avatar", () => {
    beforeEach(() => {
      vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: true } as never);
      db.pixelAvatar.findUnique.mockResolvedValue(null);
    });

    it("who has not finished onboarding goes to the avatar maker", async () => {
      db.user.findUnique.mockResolvedValue({ alumniOnboardedAt: null });
      const res = (await load()) as Response;
      expect(res.headers.get("Location")).toBe("/alumni/welcome");
    });

    it("who has finished onboarding walks straight into the lab with the default avatar", async () => {
      db.user.findUnique.mockResolvedValue({ alumniOnboardedAt: new Date() });
      const data = await load();
      expect(data.avatar).toEqual(DEFAULT_AVATAR);
      expect(data.questAccepted).toBe(false);
    });
  });

  it("sends a Core member with no avatar to the avatar maker without checking onboarding", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMember: true, hasAlumniView: false } as never);
    db.pixelAvatar.findUnique.mockResolvedValue(null);
    expect(((await load()) as Response).headers.get("Location")).toBe("/alumni/welcome");
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });
});

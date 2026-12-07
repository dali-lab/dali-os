import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));
vi.mock("~/alumni/lib/alumni-game.server", () => ({ loadQuestState: vi.fn() }));
vi.mock("~/components/alumni-game/LabSceneView", () => ({ LabSceneView: () => null }));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { loadQuestState } from "~/alumni/lib/alumni-game.server";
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
});

const load = () => loader({ request: new Request("https://os.example/alumni/lab") } as never) as Promise<any>;

describe("alumni lab loader", () => {
  it("gives an alum the quest", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMemberOrAlum: true, isAlumni: true } as never);
    expect((await load()).questEnabled).toBe(true);
  });

  it("lets a Core member, admin or student walk the lab with no quest", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMemberOrAlum: true, isAlumni: false } as never);
    const data = await load();
    expect(data.questEnabled).toBe(false);
    expect(data.userId).toBe("u1");
  });

  it("redirects someone who is neither a lab member nor an alum", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ isLabMemberOrAlum: false, isAlumni: false } as never);
    expect(((await load()) as Response).status).toBe(302);
  });
});

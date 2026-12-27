import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { mentorNote: { findUnique: vi.fn() } } }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("../../lib/visibility", () => ({ canViewMentorship: vi.fn(), canViewMentorNote: vi.fn() }));
vi.mock("../../lib/warnings.server", () => ({ canWarnMember: vi.fn(), warningsFlagOn: vi.fn() }));
vi.mock("../../lib/pair-notebook.server", () => ({ ensureMentorNotePage: vi.fn() }));
vi.mock("../../lib/note-body.server", () => ({ readMentorNoteBlocks: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { canViewMentorship, canViewMentorNote } from "../../lib/visibility";
import { loader } from "../mentorship.notes.$id";

const db = prisma as any;
const run = (url: string) =>
  loader({ request: new Request(url), params: { id: "n1" }, context: {} } as never);
const statusOf = (v: unknown) => (v as { init?: { status?: number } }).init?.status;
const dataOf = (v: unknown) => (v as { data?: unknown }).data;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "priya" } } as never);
  vi.mocked(canViewMentorship).mockResolvedValue(true);
  vi.mocked(canViewMentorNote).mockResolvedValue(true);
  db.mentorNote.findUnique.mockResolvedValue({ id: "n1", mentorId: "priya", pageId: "pg" });
});

describe("mentor note loader", () => {
  it("still throws 403 for the note page itself, so the page shows its error screen", async () => {
    vi.mocked(canViewMentorship).mockResolvedValue(false);
    await expect(run("http://x/mentorship/notes/n1")).rejects.toMatchObject({ status: 403 });
  });

  it("answers the pop-up with a 403 it can show inline when the viewer isn't a lab mentor", async () => {
    vi.mocked(canViewMentorship).mockResolvedValue(false);
    const res = await run("http://x/mentorship/notes/n1?overlay");
    expect(statusOf(res)).toBe(403);
    expect(dataOf(res)).toEqual({ id: "n1", error: "forbidden" });
  });

  it("answers the pop-up with a 403 when the per-note check refuses", async () => {
    vi.mocked(canViewMentorNote).mockResolvedValue(false);
    const res = await run("http://x/mentorship/notes/n1?overlay");
    expect(dataOf(res)).toEqual({ id: "n1", error: "forbidden" });
  });

  it("answers the pop-up with missing for a deleted note", async () => {
    db.mentorNote.findUnique.mockResolvedValue(null);
    const res = await run("http://x/mentorship/notes/n1?overlay");
    expect(statusOf(res)).toBe(404);
    expect(dataOf(res)).toEqual({ id: "n1", error: "missing" });
  });
});

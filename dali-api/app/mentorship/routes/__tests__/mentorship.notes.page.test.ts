import { describe, it, expect, beforeEach, vi } from "vitest";

const db = vi.hoisted(() => ({
  mentorNote: { findUnique: vi.fn() },
  project: { findUnique: vi.fn() },
  term: { findUnique: vi.fn() },
  domain: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
}));

vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/s3.server", () => ({
  isS3Configured: () => true,
  getDownloadUrl: vi.fn(async (key: string) => `https://signed.example/${key}`),
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ recordRouteVisit: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn(async () => "token") }));
vi.mock("../../lib/visibility", () => ({ canViewMentorship: vi.fn(), canViewMentorNote: vi.fn() }));
vi.mock("../../lib/warnings.server", () => ({ canWarnMember: vi.fn(async () => false), warningsFlagOn: vi.fn(async () => false) }));
vi.mock("../../lib/pair-notebook.server", () => ({ ensureMentorNotePage: vi.fn() }));
vi.mock("../../lib/note-body.server", () => ({ readMentorNoteBlocks: vi.fn(async () => []) }));
vi.mock("../../components/MentorNoteView", () => ({ MentorNoteView: () => null }));

import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canViewMentorship, canViewMentorNote } from "../../lib/visibility";
import { ensureMentorNotePage } from "../../lib/pair-notebook.server";
import { loader } from "../mentorship.notes.$id";

const note = {
  id: "n1",
  mentorId: "mentor",
  menteeId: "mentee",
  projectId: "p1",
  termId: "t1",
  domainId: "d1",
  weekOf: new Date("2026-10-05"),
  pageId: "page1",
  vibe: null,
  mentor: { id: "mentor", firstName: "Grace", lastName: "Hopper" },
  mentee: { id: "mentee", firstName: "Ada", lastName: "Lovelace", photoUrl: "uploads/ada.png" },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "mentor" } } as never);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(canViewMentorship).mockResolvedValue(true);
  vi.mocked(canViewMentorNote).mockResolvedValue(true);
  vi.mocked(ensureMentorNotePage).mockResolvedValue({ pageId: "page1" } as never);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true } as never);
  db.mentorNote.findUnique.mockResolvedValue(note);
  db.project.findUnique.mockResolvedValue({ name: "Bike Share" });
  db.term.findUnique.mockResolvedValue({ code: "26F", startDate: new Date("2026-09-14") });
  db.domain.findUnique.mockResolvedValue({ displayName: "Development" });
  db.user.findUnique.mockResolvedValue({ firstName: "Grace", lastName: "Hopper" });
});

describe("mentor note page loader", () => {
  it("signs the mentee's uploaded photo instead of sending the stored key", async () => {
    const data = (await loader({
      request: new Request("http://localhost/mentorship/notes/n1"),
      params: { id: "n1" },
      context: {},
    } as never)) as { mentee: { photoUrl: string | null } };
    expect(data.mentee).toEqual({
      id: "mentee",
      firstName: "Ada",
      lastName: "Lovelace",
      photoUrl: "https://signed.example/uploads/ada.png",
    });
  });
});

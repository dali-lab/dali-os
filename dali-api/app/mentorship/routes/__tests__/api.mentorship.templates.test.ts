import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("../../lib/visibility", () => ({ canViewMentorship: vi.fn() }));
vi.mock("../../lib/templates.server", () => ({ createMentorNoteTemplate: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { createMentorNoteTemplate } from "../../lib/templates.server";
import { action } from "../api.mentorship.templates";

const post = (body: unknown) =>
  action({
    request: new Request("http://localhost/api/mentorship/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  } as any) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "ada" } } as any);
  vi.mocked(isCore).mockResolvedValue(true);
});

describe("POST /api/mentorship/templates", () => {
  it("creates through the template owner with the trimmed name and the caller", async () => {
    vi.mocked(createMentorNoteTemplate).mockResolvedValue({ id: "t1" });
    const res = await post({ name: " Weekly ", isDefault: true, contentJson: { a: 1 } });
    expect(await res.json()).toEqual({ id: "t1" });
    expect(createMentorNoteTemplate).toHaveBeenCalledWith({
      name: "Weekly", contentJson: { a: 1 }, isDefault: true, actorId: "ada", request: expect.any(Request),
    });
  });

  it("only Core may create, and a blank name is refused", async () => {
    expect((await post({ name: "  " })).status).toBe(400);
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await post({ name: "x" })).status).toBe(403);
    expect(createMentorNoteTemplate).not.toHaveBeenCalled();
  });
});

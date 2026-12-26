import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/cors", () => ({ withCors: (_req: unknown, res: unknown) => res, handlePreflight: () => null }));
vi.mock("~/drive/lib/page-copy.server", () => ({ duplicatePage: vi.fn() }));
vi.mock("~/drive/lib/page-templates.server", () => ({ listPageTemplates: vi.fn() }));

import { duplicatePage } from "~/drive/lib/page-copy.server";
import { requireAuth } from "~/lib/auth";
import { HttpError } from "~/lib/http-error";
import { action } from "../api.page-templates";

const post = async () => {
  const request = new Request("http://localhost/api/page-templates", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ templatePageId: "t1", targetWorkspaceType: "EducationOffering", targetWorkspaceId: "o1", targetParentPageId: "nope" }),
  });
  const res = (await action({ request } as never)) as Response;
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
});

describe("POST /api/page-templates", () => {
  it("passes on a refusal with its own status and words", async () => {
    vi.mocked(duplicatePage).mockRejectedValue(new HttpError(404, "Folder not found"));
    expect(await post()).toEqual({ status: 404, body: { error: "Folder not found" } });
  });

  it("never shows a database error", async () => {
    vi.mocked(duplicatePage).mockRejectedValue(new Error("Invalid `prisma.page.create()` invocation: Foreign key constraint violated"));
    expect(await post()).toEqual({ status: 500, body: { error: "Couldn't create the document" } });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/drive/lib/page-copy.server", () => ({ duplicatePage: vi.fn() }));
vi.mock("~/mcp/tools/access", () => ({ canEditProject: vi.fn().mockResolvedValue(true) }));
vi.mock("~/lib/roles", async (orig) => ({ ...(await orig<typeof import("~/lib/roles")>()), isLabMember: vi.fn().mockResolvedValue(true) }));

import "~/mcp/registry";
import { prisma } from "~/lib/db.server";
import { HttpError } from "~/lib/http-error";
import { duplicatePage } from "~/drive/lib/page-copy.server";
import { mapToolError } from "~/mcp/errors";
import { runCreatePage } from "~/mcp/tools/create-page";
import { runCreateLabDocument } from "~/mcp/tools/docs/lab-documents";
import { runManagePage } from "~/mcp/tools/docs/manage-page";

const refusal = new HttpError(400, "That folder is too deeply nested");
const raw = new Error("Invalid `prisma.page.create()` invocation");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(prisma.page.findUnique).mockResolvedValue({ isTemplate: true, archivedAt: null } as never);
  vi.mocked(prisma.project.findUnique).mockResolvedValue({ id: "p1" } as never);
});

const calls: [string, () => Promise<unknown>][] = [
  ["manage_page duplicate", () => runManagePage("u1", { action: "duplicate", pageId: "d1" })],
  ["create_page from a template", () => runCreatePage("u1", { projectId: "p1", title: "Plan", fromTemplatePageId: "t1" })],
  ["create_lab_document from a template", () => runCreateLabDocument("u1", { title: "Plan", fromTemplatePageId: "t1" })],
];

describe.each(calls)("%s", (_name, run) => {
  const failWith = async (err: Error) => {
    vi.mocked(duplicatePage).mockRejectedValue(err);
    return mapToolError(await run().then(() => null, (e: unknown) => e));
  };

  it("passes on a refusal with its own status", async () => {
    expect(await failWith(refusal)).toMatchObject({ status: 400, message: "That folder is too deeply nested" });
  });

  it("never shows a database error", async () => {
    expect((await failWith(raw))?.message ?? "").not.toContain("prisma");
  });
});

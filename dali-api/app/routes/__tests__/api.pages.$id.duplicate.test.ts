import { beforeEach, expect, it, vi } from "vitest";
import { ForbiddenError } from "~/lib/http-error";

const m = vi.hoisted(() => ({ duplicatePage: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: async () => ({ ok: true, user: { sub: "u1" } }) }));
vi.mock("~/drive/lib/page-copy.server", () => ({ duplicatePage: m.duplicatePage }));

import { action } from "../api.pages.$id.duplicate";

const request = new Request("http://localhost/api/pages/p1/duplicate", { method: "POST" });
const run = async () => {
  const res = await action({ request, params: { id: "p1" } } as never);
  return { status: res.status, body: await res.json() };
};
beforeEach(() => void m.duplicatePage.mockReset());

it("copies as the signed-in session", async () => {
  m.duplicatePage.mockResolvedValue({ id: "p2", inMyDrive: true });
  expect(await run()).toEqual({ status: 200, body: { id: "p2", inMyDrive: true } });
  expect(m.duplicatePage).toHaveBeenCalledWith({ sourcePageId: "p1", createdById: "u1", request });
});

it("passes a refusal through", async () => {
  m.duplicatePage.mockRejectedValue(new ForbiddenError("You can't add here."));
  expect(await run()).toEqual({ status: 403, body: { error: "You can't add here." } });
});

it("keeps the text of an unexpected error to the server", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  m.duplicatePage.mockRejectedValue(new Error("Invalid `prisma.page.create()` invocation"));
  expect(await run()).toEqual({ status: 500, body: { error: "Couldn't duplicate" } });
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});

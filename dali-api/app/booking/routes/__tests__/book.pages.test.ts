import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ loadLinkPage: vi.fn(), loadHostPage: vi.fn(), loadManagePage: vi.fn() }));

vi.mock("~/booking/lib/guest-page.server", () => h);

import { loader as linkLoader, meta as linkMeta } from "~/booking/routes/book.$handle.$slug";
import { loader as hostLoader } from "~/booking/routes/book.$handle";
import { loader as manageLoader } from "~/booking/routes/book.manage.$token";

const request = new Request("https://x.test/book/ada/general");
const run = (fn: unknown, params: Record<string, string>) =>
  (fn as (a: unknown) => Promise<unknown>)({ request, params });

async function thrown(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  return null;
}

beforeEach(() => vi.clearAllMocks());

describe("link page loader", () => {
  it("throws a 404 when the flag is off or the link is gone", async () => {
    h.loadLinkPage.mockResolvedValue(null);
    const err = (await thrown(run(linkLoader, { handle: "ada", slug: "x" }))) as Response;
    expect(err.status).toBe(404);
  });

  it("redirects a renamed slug to the current address", async () => {
    h.loadLinkPage.mockResolvedValue({ kind: "redirect", to: "/book/ada/intro" });
    const res = (await run(linkLoader, { handle: "ada", slug: "general" })) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/book/ada/intro");
  });

  it("returns the paused state as data so the page can show the unavailable view", async () => {
    h.loadLinkPage.mockResolvedValue({ kind: "paused", link: { title: "T" }, host: { email: "a@b.c" } });
    expect(await run(linkLoader, { handle: "ada", slug: "general" })).toMatchObject({ kind: "paused", handle: "ada" });
  });

  it("returns a members-only link with a signed-out viewer", async () => {
    h.loadLinkPage.mockResolvedValue({
      kind: "ready",
      link: { audience: "MembersOnly" },
      viewer: { signedIn: false, isMember: false, name: null, email: null },
    });
    expect(await run(linkLoader, { handle: "ada", slug: "general" })).toMatchObject({
      kind: "ready",
      link: { audience: "MembersOnly" },
      viewer: { signedIn: false },
    });
  });
});

describe("link preview tags", () => {
  it("points og:image at the link's preview image and asks for a large card", async () => {
    h.loadLinkPage.mockResolvedValue({
      kind: "ready",
      link: { slug: "intro", title: "General meeting", description: null, host: { name: "Ada Lovelace" } },
      viewer: { signedIn: false, isMember: false, name: null, email: null },
    });
    const data = (await run(linkLoader, { handle: "ada", slug: "intro" })) as { imageUrl: string };
    expect(data.imageUrl).toMatch(/\/book\/ada\/intro\/preview\.png$/);
    const tags = (linkMeta as (a: unknown) => Record<string, string>[])({ data });
    expect(tags).toContainEqual({ property: "og:image", content: data.imageUrl });
    expect(tags).toContainEqual({ name: "twitter:card", content: "summary_large_image" });
  });
});

describe("host and manage loaders", () => {
  it("404 when nothing is found", async () => {
    h.loadHostPage.mockResolvedValue(null);
    h.loadManagePage.mockResolvedValue(null);
    expect(((await thrown(run(hostLoader, { handle: "ada" }))) as Response).status).toBe(404);
    expect(((await thrown(run(manageLoader, { token: "t" }))) as Response).status).toBe(404);
  });

  it("returns the data with the address params", async () => {
    h.loadHostPage.mockResolvedValue({ host: { name: "Ada" }, links: [] });
    h.loadManagePage.mockResolvedValue({ bookingId: "b1" });
    expect(await run(hostLoader, { handle: "ada" })).toEqual({ host: { name: "Ada" }, links: [], handle: "ada" });
    expect(await run(manageLoader, { token: "t" })).toEqual({ booking: { bookingId: "b1" }, token: "t" });
  });
});

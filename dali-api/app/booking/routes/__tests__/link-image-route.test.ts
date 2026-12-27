import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ resolveGuestLink: vi.fn(), renderLinkImage: vi.fn() }));

vi.mock("~/lib/db.server", () => ({ prisma: {}, Prisma: {} }));
vi.mock("~/booking/lib/route-helpers.server", () => ({ resolveGuestLink: h.resolveGuestLink }));
vi.mock("~/booking/lib/link-image.server", () => ({ renderLinkImage: h.renderLinkImage }));

import { loader } from "~/booking/routes/book.$handle.$slug.$image";

const link = { id: "l1", artSalt: null, title: "General meeting", owner: { firstName: "Ada", lastName: "Lovelace" } };
const run = (image: string) =>
  (loader as (a: unknown) => Promise<Response>)({
    request: new Request(`https://x.test/book/ada/intro/${image}`),
    params: { handle: "ada", slug: "intro", image },
  });

beforeEach(() => {
  vi.clearAllMocks();
  h.resolveGuestLink.mockResolvedValue({ ok: true, link, renamedFrom: null });
  h.renderLinkImage.mockResolvedValue(Buffer.from("png"));
});

describe("link image route", () => {
  it.each([
    ["preview.png", "preview"],
    ["art-strip.png", "strip"],
  ])("serves %s as a cacheable PNG", async (image, kind) => {
    const res = await run(image);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toContain("max-age=86400");
    expect(h.renderLinkImage).toHaveBeenCalledWith(kind, {
      id: "l1",
      artSalt: null,
      title: "General meeting",
      hostName: "Ada Lovelace",
    });
  });

  it("still serves a paused link's image, since shared links keep unfurling", async () => {
    await run("preview.png");
    expect(h.resolveGuestLink).toHaveBeenCalledWith(expect.any(Request), "ada", "intro", { allowPaused: true });
  });

  it("404s an unknown image name without looking up the link", async () => {
    expect((await run("other.png")).status).toBe(404);
    expect(h.resolveGuestLink).not.toHaveBeenCalled();
  });

  it("404s when the flag is off or the link is gone", async () => {
    h.resolveGuestLink.mockResolvedValue({ ok: false, response: new Response(null, { status: 404 }) });
    expect((await run("preview.png")).status).toBe(404);
    expect(h.renderLinkImage).not.toHaveBeenCalled();
  });

  it("answers 503 when the renderer is unavailable", async () => {
    h.renderLinkImage.mockResolvedValue(null);
    expect((await run("art-strip.png")).status).toBe(503);
  });
});

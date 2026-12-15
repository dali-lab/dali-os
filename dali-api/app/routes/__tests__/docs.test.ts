import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = vi.hoisted(() => ({ requireLabViewer: vi.fn() }));
const help = vi.hoisted(() => ({ visibleHelpArticles: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/lab-viewer.server", () => viewer);
vi.mock("~/help/library.server", () => help);

import { DEVELOPER_ACCESS, DEVELOPER_DOCS_ACCESS } from "~/lib/developer-access";
import { handle, loader, meta } from "~/routes/docs.$";
import { loader as indexLoader } from "~/routes/docs-index";

const get = (path: string) => new Request(`https://os.example${path}`);
const args = (path: string, splat: string) => ({ request: get(path), params: { "*": splat }, context: {} }) as never;

beforeEach(() => {
  viewer.requireLabViewer.mockReset().mockResolvedValue({ userId: "u1", roles: { isLabMember: true, isCurrentMember: true } });
  help.visibleHelpArticles.mockReset().mockResolvedValue([
    { slug: "rooms", title: "Rooms", url: "/help/articles/rooms" },
  ]);
});

describe("docs access", () => {
  it("checks the viewer with the developer docs rule on every docs route", async () => {
    await loader(args("/docs/building/webhooks", "building/webhooks"));
    await indexLoader({ request: get("/docs"), params: {}, context: {} } as never).catch(() => undefined);
    expect(viewer.requireLabViewer).toHaveBeenCalledTimes(2);
    for (const [, options] of viewer.requireLabViewer.mock.calls) expect(options).toBe(DEVELOPER_DOCS_ACCESS);
  });

  it("allows current members and refuses the alumni view", () => {
    expect(DEVELOPER_DOCS_ACCESS.allow({ isCurrentMember: true })).toBe(true);
    expect(DEVELOPER_DOCS_ACCESS.allow({ isCurrentMember: false })).toBe(false);
  });

  it("still lets alumni manage their own API keys", () => {
    expect(DEVELOPER_ACCESS.allow({ isLabMember: true })).toBe(true);
    expect(DEVELOPER_ACCESS.allow({ isLabMember: false })).toBe(false);
  });

  it("shows nothing to a viewer the gate refuses", async () => {
    viewer.requireLabViewer.mockRejectedValue(new Response("Not found", { status: 404 }));
    await expect(loader(args("/docs/building/webhooks", "building/webhooks"))).rejects.toMatchObject({ status: 404 });
    await expect(indexLoader({ request: get("/docs"), params: {}, context: {} } as never)).rejects.toMatchObject({ status: 404 });
  });
});

describe("docs index", () => {
  it("redirects /docs to the overview", async () => {
    const res = (await indexLoader({ request: get("/docs"), params: {}, context: {} } as never)) as Response;
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/docs/building/overview");
  });
});

describe("docs page loader", () => {
  it("returns the page with its nav, outline and group", async () => {
    const res = await loader(args("/docs/building/webhooks", "building/webhooks"));
    expect(res.title).toBe("Webhooks");
    expect(res.section).toBe("Building on DALI OS");
    expect(res.nav.developer.find((s) => s.open)?.title).toBe("Building on DALI OS");
    expect(res.nav.developer.flatMap((s) => s.groups).flatMap((g) => g.pages).filter((p) => p.active).map((p) => p.slug)).toEqual([
      "building/webhooks",
    ]);
    expect(res.outline.map((o) => o.text)).toContain("Headers");
    expect(res.slugs).toContain("building/webhooks");
  });

  it("opens the Contributing section for a contributing page", async () => {
    const res = await loader(args("/docs/contributing/testing", "contributing/testing"));
    expect(res.nav.developer.find((s) => s.open)?.title).toBe("Contributing");
  });

  it("renders the help areas collapsed with Overview inactive", async () => {
    const res = await loader(args("/docs/building/webhooks", "building/webhooks"));
    expect(res.nav.links).toEqual([{ slug: "overview", title: "Overview", href: "/help", active: false }]);
    expect([...res.nav.sections, ...res.nav.core].some((s) => s.open)).toBe(false);
  });

  it("still shows the developer groups when the viewer can see no help articles", async () => {
    help.visibleHelpArticles.mockResolvedValue([]);
    const res = await loader(args("/docs/building/webhooks", "building/webhooks"));
    expect(res.nav.links).toEqual([]);
    expect(res.nav.sections).toEqual([]);
    expect(res.nav.developer.map((s) => s.title)).toEqual(["Building on DALI OS", "Contributing"]);
  });

  it("ignores a trailing slash", async () => {
    expect((await loader(args("/docs/building/webhooks/", "building/webhooks/"))).title).toBe("Webhooks");
  });

  it("answers 404 for an unknown or empty slug", async () => {
    await expect(loader(args("/docs/nope", "nope"))).rejects.toMatchObject({ init: { status: 404 } });
    await expect(loader(args("/docs/", ""))).rejects.toMatchObject({ init: { status: 404 } });
  });
});

describe("docs page head", () => {
  it("titles the tab and builds the breadcrumb as Help / section / page", () => {
    expect(meta({ data: { title: "Webhooks" } } as never)).toEqual([{ title: "Webhooks · Help · DALI OS" }]);
    expect(meta({ data: undefined } as never)).toEqual([{ title: "Help · DALI OS" }]);
    expect(handle.breadcrumbTrail({ title: "Webhooks", section: "Building on DALI OS" })).toEqual([
      { label: "Help", to: "/help" },
      { label: "Building on DALI OS" },
      { label: "Webhooks" },
    ]);
    expect(handle.breadcrumbTrail({})).toBeNull();
  });
});

describe("developer docs titles", () => {
  it("has a single Overview-free introduction page", async () => {
    const res = await loader(args("/docs/building/overview", "building/overview"));
    expect(res.title).toBe("Introduction");
  });
});

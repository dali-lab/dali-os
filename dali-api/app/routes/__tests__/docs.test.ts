import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = vi.hoisted(() => ({ requireLabViewer: vi.fn() }));
vi.mock("~/lib/lab-viewer.server", () => viewer);

import { DEVELOPER_ACCESS } from "~/lib/developer-access";
import { handle, loader, meta } from "~/routes/docs.$";
import { loader as indexLoader } from "~/routes/docs-index";

const get = (path: string) => new Request(`https://os.example${path}`);
const args = (path: string, splat: string) => ({ request: get(path), params: { "*": splat }, context: {} }) as never;

beforeEach(() => {
  viewer.requireLabViewer.mockReset().mockResolvedValue({ userId: "u1" });
});

describe("docs access", () => {
  it("checks the viewer with the developer access rule on every docs route", async () => {
    await loader(args("/docs/building/webhooks", "building/webhooks"));
    await indexLoader({ request: get("/docs"), params: {}, context: {} } as never).catch(() => undefined);
    expect(viewer.requireLabViewer).toHaveBeenCalledTimes(2);
    for (const [, options] of viewer.requireLabViewer.mock.calls) expect(options).toBe(DEVELOPER_ACCESS);
  });

  it("allows members and alumni and refuses everyone else", () => {
    expect(DEVELOPER_ACCESS.allow({ isLabMemberOrAlum: true })).toBe(true);
    expect(DEVELOPER_ACCESS.allow({ isLabMemberOrAlum: false })).toBe(false);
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
    expect(res.group).toBe("Hear from DALI OS");
    expect(res.nav.find((s) => s.open)?.title).toBe("Building on DALI OS");
    expect(res.nav.flatMap((s) => s.groups).flatMap((g) => g.pages).filter((p) => p.active).map((p) => p.slug)).toEqual([
      "building/webhooks",
    ]);
    expect(res.outline.map((o) => o.text)).toContain("Headers");
    expect(res.slugs).toContain("building/webhooks");
  });

  it("opens the Contributing section for a contributing page", async () => {
    const res = await loader(args("/docs/contributing/testing", "contributing/testing"));
    expect(res.nav.find((s) => s.open)?.title).toBe("Contributing");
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
  it("titles the tab and builds the breadcrumb as Developer docs / group / page", () => {
    expect(meta({ data: { title: "Webhooks" } } as never)).toEqual([{ title: "Webhooks · Developer docs · DALI OS" }]);
    expect(meta({ data: undefined } as never)).toEqual([{ title: "Developer docs · DALI OS" }]);
    expect(handle.breadcrumbTrail({ title: "Webhooks", group: "Hear from DALI OS" })).toEqual([
      { label: "Developer docs", to: "/docs" },
      { label: "Hear from DALI OS" },
      { label: "Webhooks" },
    ]);
    expect(handle.breadcrumbTrail({})).toBeNull();
  });
});

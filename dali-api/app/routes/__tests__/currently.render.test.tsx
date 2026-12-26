import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/roles", () => ({}));
vi.mock("~/lib/photo", () => ({}));
vi.mock("~/projects/lib/project-cover.server", () => ({}));
vi.mock("~/blog/lib/story-cover.server", () => ({}));
vi.mock("~/blog/lib/blog-post.server", () => ({}));
vi.mock("~/community/lib/gallery.server", () => ({}));
vi.mock("~/projects/lib/showcase-view.server", () => ({}));

import Currently from "~/routes/currently";

it("keeps each section tall enough for its cards, and scrolls when the window is short", () => {
  const data = {
    alumni: false,
    termCode: "26F",
    stats: { members: 1, projects: 1, partners: 1, hours: null, photos: 1 },
    projects: [{ id: "p1", name: "Hood", iconEmoji: null, status: "Active", firstTermCode: "26F", imageUrl: null, thumbUrl: null, partners: [], showcaseStatus: null }],
    showcaseProjects: [],
    stories: [],
    storiesTotal: 0,
    gallery: [],
  };
  const Stub = createRoutesStub([{ id: "c", path: "/", Component: Currently, loader: () => data }]);
  const html = renderToStaticMarkup(createElement(Stub, { initialEntries: ["/"], hydrationData: { loaderData: { c: data } } }));

  expect(html).toContain("Hood");
  expect(html).not.toContain("min-h-24");
  expect(html).toMatch(/^<div class="[^"]*md:overflow-y-auto/);
  const sections = html.match(/<section[^>]*>/g)!;
  expect(sections).toHaveLength(3);
  for (const s of sections) {
    expect(s).toMatch(/--floor:\d+px/);
    expect(s).toContain("md:min-h-[var(--floor)]");
  }
});

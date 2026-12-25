// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createMemoryRouter, matchRoutes, RouterProvider } from "react-router";
import type { RouteConfigEntry } from "@react-router/dev/routes";
import routeConfig from "~/routes";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-auth.server", () => ({ requirePartnerAccount: vi.fn() }));
vi.mock("~/components/dino/DinoGame", () => ({ DinoGame: () => null }));
vi.mock("~/components/NotificationBell", () => ({
  useAttentionFeed: () => ({ tasks: [], items: [], projectTasks: [], totals: undefined }),
}));
vi.mock("~/components/AttentionPanel", () => ({ TasksDrawer: () => null, attentionTotal: () => 0 }));
vi.mock("~/components/CommandPalette", () => ({ CommandPalette: () => null }));

import PartnerLayout, { ErrorBoundary } from "~/partners/routes/partner-layout";
import NotFound, { loader } from "../portal.$";

type Node = { path?: string; index?: boolean; file: string; children?: Node[] };
const toTree = (entries: RouteConfigEntry[]): Node[] =>
  entries.map((e) => ({ path: e.path, index: e.index, file: e.file, children: e.children && toTree(e.children) }) as Node);
const filesFor = async (url: string) =>
  matchRoutes(toTree(await routeConfig) as never, url)?.map((m) => (m.route as unknown as Node).file);

describe("an address that isn't a page", () => {
  it.each([
    ["/portal/nope", "routes/applicant-layout.tsx"],
    ["/portal/education/o1/nope", "routes/applicant-layout.tsx"],
    ["/partner/nope", "partners/routes/partner-layout.tsx"],
  ])("%s stays inside its portal", async (url, layout) => {
    expect(await filesFor(url)).toEqual([layout, "routes/portal.$.tsx"]);
  });

  it.each([
    ["/portal", "routes/portal.tsx"],
    ["/portal/apply", "routes/portal.apply.tsx"],
    ["/partner/login", "partners/routes/partner.login.tsx"],
    ["/partner/invite/abc", "partners/routes/partner.invite.$token.tsx"],
  ])("%s still opens its own page", async (url, file) => {
    expect((await filesFor(url))?.at(-1)).toBe(file);
  });

  it("answers 404", () => {
    let thrown: unknown;
    try {
      loader();
    } catch (e) {
      thrown = e;
    }
    expect((thrown as Response).status).toBe(404);
  });

  it("keeps the partner sidebar and points home", async () => {
    const shell = {
      user: { email: "pat@example.com", firstName: "Pat" },
      orgName: "Tuck",
      orgGroups: [],
      avatarUrl: null,
      impersonating: false,
      impersonationWrites: false,
    };
    const router = createMemoryRouter(
      [
        {
          id: "partners/routes/partner-layout",
          path: "/partner",
          loader: () => shell,
          Component: PartnerLayout,
          ErrorBoundary,
          children: [{ path: "*", loader, Component: NotFound }],
        },
      ],
      { initialEntries: ["/partner/nope"] },
    );
    const { container } = renderDom(
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(container.querySelector('nav[aria-label="Breadcrumb"]')?.textContent).toBe("Page not found");
    expect(container.textContent).toContain("We couldn't find that page.");
    expect(container.textContent).toContain("Documents");
    expect([...container.querySelectorAll("a")].find((a) => a.textContent === "Back to home")?.getAttribute("href")).toBe("/partner");
  });
});

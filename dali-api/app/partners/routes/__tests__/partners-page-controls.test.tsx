// @vitest-environment jsdom
import { appliedFilters, filterColumns, pickFilter } from "~/components/__tests__/filter-bar-helpers";
import { describe, expect, it, vi } from "vitest";
import { act } from "react";
import { RouterProvider, createMemoryRouter } from "react-router";
import { renderDom, click } from "~/test-utils/render";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("../../components/PlanningTable", () => ({ PlanningTable: () => null }));
vi.mock("../../components/ProjectPlanningTable", () => ({ ProjectPlanningTable: () => null }));
vi.mock("../../components/planning/StartReturnModal", () => ({
  StartReturnModal: () => <div data-testid="start-return" />,
}));
vi.mock("../../lib/planning-gap", () => ({
  buildPlanningGap: () => ({}),
  buildPlanningProjects: () => ({ renewing: [{}], fresh: [{}, {}], totals: { renewing: 1, fresh: 2, spots: 0 } }),
  findPlanningProject: () => null,
}));

import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import Layout from "../partners-crm-layout";
import Directory from "../core.partners.directory";
import Planning from "../core.partners.planning";

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const WithPageMenu = () => (
  <PageBarSlotProvider>
    <OverflowMenu />
    <Layout />
  </PageBarSlotProvider>
);

function mount(path: string, loaderData: object, Page: () => React.ReactElement | null) {
  const router = createMemoryRouter(
    [{ Component: WithPageMenu, children: [{ path: path.split("?")[0], loader: () => loaderData, Component: Page }] }],
    { initialEntries: [path] },
  );
  return { router, ...renderDom(<RouterProvider router={router} />) };
}

const row = (c: HTMLElement) => c.querySelector("[data-density]")!;
const labelled = (c: HTMLElement, label: string) => c.querySelector<HTMLElement>(`[aria-label="${label}"]`);

const planningData = (over: object = {}) => ({
  terms: [{ id: "t1", code: "26F" }],
  termId: "t1",
  hasIntentData: true,
  replied: 3,
  roster: 10,
  intentSetup: { kind: "ready" },
  domains: [],
  items: [],
  listOnlyItems: [],
  maintaining: [],
  projectInfo: {},
  applicationInfo: {},
  returnableProjects: [],
  returning: [],
  coreMembers: [],
  spotDomains: [],
  ...over,
});

const filters = (c: HTMLElement) => c.querySelector("[data-slot=filter-bar]")!;

describe("Partner pages put the main action beside the tabs and the rest in the row below", () => {
  it("directory: search, filters and a primary New menu", async () => {
    const { container } = mount("/core/partners/directory", { rows: [] }, Directory as never);
    await settle();
    const r = row(container);
    const f = filters(container);
    expect(f.contains(container.querySelector('input[aria-label="Search the directory"]'))).toBe(true);
    expect(f.textContent).toContain("0 records");
    expect(f.textContent).not.toContain("Export CSV");
    const primary = [...r.querySelectorAll("button")].find((b) => b.textContent?.includes("New"))!;
    click(primary);
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim());
    expect(items).toEqual(["Organization", "Individual partner", "Contact"]);
  });

  it("directory: exports the rows that match from the page menu", async () => {
    const hrefs: string[] = [];
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      hrefs.push(this.getAttribute("href")!);
    });
    const { container } = mount("/core/partners/directory?q=tuck", { rows: [] }, Directory as never);
    await settle();
    click(container.querySelector('button[aria-label="More actions"]')!);
    click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) => e.textContent?.trim() === "Export CSV")!);
    expect(hrefs).toEqual(["/api/partner-directory.csv?q=tuck"]);
    clicked.mockRestore();
  });

  it("planning: group toggle, option toggles, term filter and the Start a return primary", async () => {
    const { container, router } = mount("/core/partners/planning?group=domain", planningData(), Planning as never);
    await settle();
    const r = row(container);
    const f = filters(container);
    expect(f.textContent).toContain("3 of 10 replied");
    expect(f.textContent).toContain("26F");
    expect(await filterColumns()).toEqual(["Also include"]);
    await pickFilter("Also include", "Backlog");
    expect(appliedFilters()).toEqual({ "Also include": "Backlog" });
    const byProject = [...f.querySelectorAll('[role="radiogroup"][aria-label="Group by"] [role="radio"]')].find((b) => b.textContent === "By project")!;
    click(byProject);
    await settle();
    expect(router.state.location.search).not.toContain("group=domain");
    expect(container.textContent).not.toContain("3 of 10 replied");
    expect(filters(container).textContent).toContain("3 projects");
    expect(container.querySelector('[data-testid="start-return"]')).toBeNull();
    click([...r.querySelectorAll("button")].find((b) => b.textContent === "Start a return")!);
    expect(container.querySelector('[data-testid="start-return"]')).not.toBeNull();
  });

  it("planning: no term filter or primary without a term", async () => {
    const { container } = mount("/core/partners/planning", planningData({ termId: null }), Planning as never);
    await settle();
    expect(row(container).textContent).not.toContain("Start a return");
  });
});

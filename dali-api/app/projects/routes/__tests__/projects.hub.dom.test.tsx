// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/lib/auth", () => ({}));
vi.mock("~/lib/roles", () => ({}));
vi.mock("~/lib/feature-flags.server", () => ({}));
vi.mock("~/lib/project-templates.server", () => ({}));
vi.mock("~/lib/events/emit.server", () => ({}));
vi.mock("~/lib/groups.server", () => ({}));
vi.mock("~/lib/infra/provision.server", () => ({}));
vi.mock("~/projects/lib/project-create.server", () => ({}));
vi.mock("~/projects/lib/project-cover.server", () => ({}));

import { DialogProvider } from "~/components/ui/dialog";
import { click, renderDom, typeInto } from "~/test-utils/render";
import ProjectsListPage from "../projects.hub";

const project = (id: string, name: string, termCodes: string[]) => ({
  id,
  name,
  iconEmoji: null,
  status: "Active",
  firstTermCode: termCodes[0],
  termCodes,
  imageUrl: null,
  thumbUrl: null,
  partners: [],
  showcaseStatus: null,
});

const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

async function mount(over: Record<string, unknown> = {}, action: () => unknown = () => null, url = "/projects") {
  const data = {
    rows: [project("p1", "Atlas", ["26F"]), project("p2", "Beacon", ["26S"])],
    terms: [
      { id: "t26f", code: "26F" },
      { id: "t26s", code: "26S" },
    ],
    currentTermCode: "26F",
    partnerOrgs: [],
    canEdit: true,
    canStaff: true,
    projectTemplates: [],
    provisionTargets: null,
    ...over,
  };
  const Stub = createRoutesStub([
    { path: "/projects", Component: ProjectsListPage as never, loader: () => data, action },
    { path: "/projects/:id", Component: () => <p>Project page</p> },
  ]);
  const { container } = renderDom(
    <DialogProvider>
      <Stub initialEntries={[url]} />
    </DialogProvider>,
  );
  await tick();
  await tick();
  return container;
}

describe("Projects page", () => {
  it("opens on the current term and changes it from the term picker", async () => {
    const page = await mount();
    expect(page.textContent).toContain("Atlas");
    expect(page.textContent).not.toContain("Beacon");
    const picker = page.querySelector('[aria-label="Term"]')!;
    expect(picker.textContent).toContain("26F (current)");
    click(picker);
    await tick();
    click([...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("26S"))!);
    await tick();
    expect(page.textContent).toContain("Beacon");
    expect(page.textContent).not.toContain("Atlas");
  });

  it("shows every term from a link that cleared the term", async () => {
    const page = await mount({}, undefined, "/projects?f.term=");
    expect(page.querySelector('[aria-label="Term"]')!.textContent).toBe("All terms");
    expect(page.textContent).toContain("Atlas");
    expect(page.textContent).toContain("Beacon");
  });

  it("keeps the term when Clear resets the search and filters", async () => {
    const page = await mount({}, undefined, "/projects?f.term=26S&f.status=Paused&q=zzz");
    expect(page.textContent).not.toContain("Beacon");
    click(button("Clear")!);
    await tick();
    await tick();
    expect(page.querySelector('[aria-label="Term"]')!.textContent).toBe("26S");
    expect(page.textContent).toContain("Beacon");
    expect(page.textContent).not.toContain("Atlas");
  });

  it("keeps New project in reach when nothing matches", async () => {
    const page = await mount({ rows: [] });
    expect(page.textContent).toContain("No projects");
    expect(button("New project")).toBeDefined();
  });

  it("offers New project only to Core", async () => {
    await mount({ canEdit: false });
    expect(button("New project")).toBeUndefined();
  });

  it("keeps the dialog and what was typed when the server says no", async () => {
    await mount({}, () => ({ error: "That term no longer exists." }));
    click(button("New project")!);
    await tick();
    const name = document.querySelector<HTMLInputElement>('input[name="name"]')!;
    typeInto(name, "Compass");
    act(() => name.form!.requestSubmit());
    await tick();
    await tick();
    expect(document.body.textContent).toContain("That term no longer exists.");
    expect(document.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Compass");
  });

  it.each([
    ["?f.website=Published", "Atlas", "Beacon"],
    ["?f.website=Needs+review", "Beacon", "Atlas"],
    ["?public=Published&f.none=", "Atlas", null],
    ["?f.website=Live", "Atlas", "Beacon"],
  ])("opens a saved website link %s", async (search, shown, hidden) => {
    const page = await mount(
      {
        currentTermCode: null,
        rows: [
          { ...project("p1", "Atlas", ["26F"]), showcaseStatus: "Published" },
          { ...project("p2", "Beacon", ["26S"]), showcaseStatus: "NeedsReview" },
        ],
      },
      undefined,
      `/projects${search}`,
    );
    expect(page.textContent).toContain(shown);
    if (hidden) expect(page.textContent).not.toContain(hidden);
  });
});

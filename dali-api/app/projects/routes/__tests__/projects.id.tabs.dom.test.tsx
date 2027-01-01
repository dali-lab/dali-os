// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";

vi.mock("~/lib/db.server");
vi.mock("react-router", async (orig) => ({
  ...(await orig<typeof import("react-router")>()),
  useActionData: () => undefined,
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
vi.mock("../../lib/project-detail.server", () => ({ loadProjectDetail: vi.fn() }));
vi.mock("../../lib/project-detail-actions.server", () => ({ runProjectDetailAction: vi.fn() }));
vi.mock("~/components/collab/PresenceBar", () => ({ PresenceBar: () => null }));
vi.mock("~/components/collab/PresenceProvider", () => ({
  PresenceProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("../../components/ProjectViewSwitch", () => ({ ProjectViewSwitch: () => null }));
vi.mock("~/mentorship/components/ProjectMentorshipTab", () => ({
  ProjectMentorshipTab: () => <div data-testid="mentorship" />,
}));
vi.mock("~/components/drive/DriveBrowser", () => ({ DriveBrowser: () => null }));
vi.mock("~/projects/components/detail/ProjectHeader", () => ({
  ProjectHeader: () => <header data-testid="header">Atlas</header>,
}));
vi.mock("~/projects/components/detail/ProjectSettings", () => ({
  ScopeTab: () => <div data-testid="settings-view" />,
  SaveAsTemplateSection: () => null,
  DeleteProjectSection: () => null,
}));
vi.mock("~/projects/components/detail/ProjectOverview", () => ({
  ProjectOverview: () => <div data-testid="overview" />,
}));
vi.mock("~/projects/components/detail/ProjectDriveTab", async () => {
  const { PageRowControls } = await import("~/components/os-page");
  const { Upload } = await import("lucide-react");
  return {
    ProjectDriveTab: () => (
      <div data-testid="drive">
        <PageRowControls controls={[{ key: "up", label: "Upload", icon: Upload, primary: true, onClick: () => {} }]} />
      </div>
    ),
  };
});
vi.mock("~/projects/progress/ProgressTab", async () => {
  const { PageRowControls } = await import("~/components/os-page");
  const { Plus } = await import("lucide-react");
  return {
    ProgressTab: () => (
      <div data-testid="progress-tab">
        <PageRowControls controls={[{ key: "new", label: "New", icon: Plus, primary: true, onClick: () => {} }]} />
      </div>
    ),
  };
});

import { renderDom, click } from "~/test-utils/render";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarSlotProvider } from "~/components/shell/page-bar-slot";
import ProjectDetail from "../projects.$id";

function loaderData(over: Record<string, unknown> = {}) {
  return {
    project: { id: "p1", name: "Atlas", partners: [] },
    teams: [],
    progress: { boardKind: "Standard", terms: [], anchor: "None", todayMs: 0 },
    overview: { partnerCheckInAt: null, renewalDecisionDueAt: null },
    upcomingMeetings: [],
    boardOptions: { epics: [], members: [], terms: [], currentTermId: null },
    tasks: [],
    canEdit: true,
    canViewScope: true,
    canViewMentorshipTab: true,
    collabToken: null,
    ...over,
  };
}

function mount(search: string, over: Record<string, unknown> = {}) {
  const Page = ProjectDetail as unknown as (p: { loaderData: unknown }) => ReactNode;
  return renderDom(
      <MemoryRouter initialEntries={[`/projects/p1${search}`]}>
        <PageBarSlotProvider>
          <OverflowMenu />
          <Page loaderData={loaderData(over)} />
        </PageBarSlotProvider>
      </MemoryRouter>,
  );
}

const tabs = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('[data-slot="tabs"] a')];
const settingsTab = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-slot="settings"] a[aria-label="Settings"]');
const selected = (c: HTMLElement) =>
  tabs(c)
    .filter((t) => t.getAttribute("aria-current") === "page")
    .map((t) => t.textContent);

describe("project page tabs", () => {
  it("keeps the same header node when the tab changes", () => {
    const { container } = mount("");
    const header = container.querySelector('[data-testid="header"]');
    expect(header).not.toBeNull();
    click(tabs(container).find((t) => t.textContent === "Drive")!);
    expect(container.querySelector('[data-testid="drive"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="header"]')).toBe(header);
    click(tabs(container).find((t) => t.textContent === "Overview")!);
    expect(container.querySelector('[data-testid="header"]')).toBe(header);
  });

  it("opens on Overview, the first tab, with no param", () => {
    const { container } = mount("");
    expect(selected(container)).toEqual(["Overview"]);
    expect(tabs(container).map((t) => t.textContent)).toEqual(["Overview", "Progress", "Drive", "Mentorship"]);
    expect(container.querySelector('[data-testid="overview"]')).not.toBeNull();
  });

  it("opens Progress from a link that names it", () => {
    const { container } = mount("?tab=progress&task=t1");
    expect(container.querySelector('[data-testid="progress-tab"]')).not.toBeNull();
  });

  it("shows no progress tab when the server sent no progress data", () => {
    const { container } = mount("?tab=progress", { progress: null });
    expect(container.querySelector('[data-testid="progress-tab"]')).toBeNull();
  });

  it.each([
    ["?tab=overview", "Overview"],
    ["?tab=details", "Overview"],
    ["?tab=board", "Progress"],
    ["?tab=drive", "Drive"],
    ["?tab=mentorship", "Mentorship"],
    ["?tab=nonsense", "Overview"],
  ])("resolves %s to %s", (search, label) => {
    const { container } = mount(search);
    expect(selected(container)).toEqual([label]);
  });

  it("falls back to Overview for a mentorship link when the viewer cannot see it", () => {
    const { container } = mount("?tab=mentorship", { canViewMentorshipTab: false });
    expect(selected(container)).toEqual(["Overview"]);
    expect(tabs(container).map((t) => t.textContent)).not.toContain("Mentorship");
    expect(container.querySelector('[data-testid="mentorship"]')).toBeNull();
  });

  it("ends the row with an icon-only settings tab, and ?tab=settings opens it", () => {
    const { container } = mount("?tab=settings");
    expect(selected(container)).toEqual([]);
    expect(settingsTab(container)!.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector('[data-testid="settings-view"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="progress-tab"]')).toBeNull();
    click(tabs(container).find((t) => t.textContent === "Drive")!);
    expect(container.querySelector('[data-testid="settings-view"]')).toBeNull();
    expect(selected(container)).toEqual(["Drive"]);
    expect(settingsTab(container)!.hasAttribute("aria-current")).toBe(false);
    click(settingsTab(container)!);
    expect(container.querySelector('[data-testid="settings-view"]')).not.toBeNull();
  });

  it("opens the Settings tab from the page menu", () => {
    const { container } = mount("");
    click(container.querySelector('button[aria-label="More actions"]')!);
    click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((r) => r.textContent === "Settings")!);
    expect(settingsTab(container)!.getAttribute("aria-current")).toBe("page");
  });

  it("has no settings tab or row, and ignores ?tab=settings, for viewers who cannot see settings", () => {
    const { container } = mount("?tab=settings", { canViewScope: false });
    expect(settingsTab(container)).toBeNull();
    expect(container.querySelector('button[aria-label="More actions"]')).toBeNull();
    expect(container.querySelector('[data-testid="settings-view"]')).toBeNull();
    expect(selected(container)).toEqual(["Overview"]);
  });

  it("shows each tab's own controls in the page row and swaps them with the tab", () => {
    const { container } = mount("?tab=progress");
    const rowLabels = () =>
      [...container.querySelectorAll("[data-density] button:not([role=tab])")].map((b) => b.textContent?.trim());
    expect(rowLabels()).toContain("New");
    click(tabs(container).find((t) => t.textContent === "Drive")!);
    expect(rowLabels()).toContain("Upload");
    expect(rowLabels()).not.toContain("New");
    click(tabs(container).find((t) => t.textContent === "Overview")!);
    expect(rowLabels()).not.toContain("Upload");
    expect(rowLabels()).not.toContain("New");
  });
});

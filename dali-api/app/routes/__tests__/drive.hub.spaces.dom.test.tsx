// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, Outlet, useLocation } from "react-router";

vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true), redirectPartnerToPortal: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({ loadDriveScopes: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ findHiringFolder: vi.fn() }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/drive/lib/space-data.server", () => ({ loadSpacesColumn: vi.fn() }));
vi.mock("~/drive/lib/drive-hub.server", () => ({
  loadProjectWorkspaces: vi.fn(),
  loadEducationWorkspaces: vi.fn(),
  loadAllDocTags: vi.fn(),
  loadItemTagIds: vi.fn(),
}));

import DriveHub from "~/routes/drive.hub";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = new Date("2026-01-01T00:00:00Z");
const item = (type: "doc" | "folder", id: string, parentFolderId: string | null, extra: object = {}) => ({
  type,
  id,
  title: `${type} ${id}`,
  parentFolderId,
  iconEmoji: null,
  updatedAt: at,
  href: `/documents/${id}`,
  ...extra,
});

const SPACES = {
  showCore: true,
  projects: [{ id: "p1", name: "Bike Share", iconEmoji: null }],
  allProjectsCount: 4,
  courses: [],
  allCoursesCount: 0,
  pastCount: 2,
};

const scopes = [
  { id: "mine", label: "My Drive", iconEmoji: null, rootFolderId: null, items: [] },
  { id: "lab", label: "Lab-wide", iconEmoji: null, rootFolderId: null, items: [item("doc", "d1", null, { ownerName: "Ada Lovelace" })] },
  {
    id: "projects",
    label: "Projects",
    iconEmoji: null,
    scopeAudience: "Project members",
    items: [
      item("folder", "p1", null, { title: "Bike Share", system: true }),
      item("doc", "pd1", "p1", { audience: { kind: "people", label: "Limited to 3 people and groups", limitedCount: 3, permission: "Edit" } }),
    ],
  },
];

const base = { driveScopes: scopes, allTags: [], itemTagIds: {}, terms: [], selectedTerm: null, canManageAgreements: false, viewerId: "u1", hasAlumniView: false };

let container: HTMLDivElement | undefined;
let root: Root | undefined;
let search = "";

const FETCHED: Record<string, unknown> = {
  "/api/drive/home": { meetings: [], recents: [], starred: [] },
  "/api/drive/past": { spaces: [] },
  "/api/drive/trash": { items: [{ id: "t1", type: "doc", title: "Old plan", parentFolderId: null, archivedAt: "2026-01-01T00:00:00Z" }], nextCursor: null, retentionDays: 30 },
  "/api/drive/space": { kind: "project", name: "Bike Share", iconEmoji: null, startTerm: "26F", partnerName: "Hanover Parks", members: [], memberCount: 6 },
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const key = String(url).split("?")[0];
      return new Response(JSON.stringify(FETCHED[key] ?? {}), { status: key in FETCHED ? 200 : 404 });
    }),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  container = undefined;
  root = undefined;
  vi.unstubAllGlobals();
});

function Shell() {
  search = useLocation().search;
  return createElement("div", null, createElement(Outlet));
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function mountHub(url: string, data: object) {
  const Stub = createRoutesStub([{ Component: Shell, children: [{ path: "/drive", Component: DriveHub, loader: () => data }] }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(DialogProvider, null, createElement(ToastProvider, null, createElement(Stub, { initialEntries: [url] }))));
  });
  await settle();
}

const q = (testId: string) => container!.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

async function click(testId: string) {
  await act(async () => {
    q(testId)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await settle();
}

describe("DriveHub with the Drive spaces flag off", () => {
  it("is the old hub: no spaces column, the Drive title, no space header", async () => {
    await mountHub("/drive?scope=lab", { ...base, spaces: null });
    expect(q("drive-spaces-column")).toBeNull();
    expect(q("space-line")).toBeNull();
    expect(q("drive-home")).toBeNull();
    expect(container!.querySelector("h1")?.textContent).toBe("Drive");
    expect(q("drive-item-owner")).toBeNull();
    expect(q("drive-new-menu-lab")).not.toBeNull();
  });

  it("still opens Trash from its address", async () => {
    await mountHub("/drive?scope=trash", { ...base, spaces: null });
    expect(q("drive-trash")).not.toBeNull();
    expect(q("drive-browser")).toBeNull();
  });

  it("shows the drive chooser at /drive, not Home", async () => {
    await mountHub("/drive", { ...base, spaces: null });
    expect(q("drive-home")).toBeNull();
    expect(q("drive-scope-lab")).not.toBeNull();
  });
});

describe("DriveHub with the Drive spaces flag on", () => {
  it("lands on Home when no scope is in the URL, with the spaces column beside it", async () => {
    await mountHub("/drive", { ...base, spaces: SPACES });
    expect(q("drive-spaces-column")).not.toBeNull();
    expect(q("drive-home")).not.toBeNull();
    expect(q("drive-space-home")!.getAttribute("aria-current")).toBe("page");
  });

  it("opens Lab with its fixed line and no info card or members chip", async () => {
    await mountHub("/drive?scope=lab", { ...base, spaces: SPACES });
    expect(q("space-title")!.textContent).toBe("Lab");
    expect(q("space-subtitle")!.textContent).toBe("Everyone in the lab");
    expect(q("space-info-card")).toBeNull();
    expect(q("space-members-chip")).toBeNull();
    expect(q("drive-space-lab")!.getAttribute("aria-current")).toBe("page");
    expect(q("drive-item-owner")!.textContent).toBe("Ada Lovelace");
    expect(q("drive-item-who")!.textContent).toBe("Everyone in the lab");
  });

  it("opens a project as a space page: facts, members chip, who can see it and the info card", async () => {
    await mountHub("/drive?scope=projects&folder=p1", { ...base, spaces: SPACES });
    expect(q("space-title")!.textContent).toBe("Bike Share");
    expect(q("space-subtitle")!.textContent).toBe("Project space, started 26F, partner Hanover Parks");
    expect(q("space-members-chip")!.textContent).toContain("Project team, 6");
    expect(q("space-info-card")!.textContent).toContain("This space belongs to the Bike Share project.");
    expect(q("drive-space-project-p1")!.getAttribute("aria-current")).toBe("page");
    const who = q("drive-item-who")!;
    expect(who.textContent).toBe("Limited to 3 people");
    expect(who.className).toContain("text-os-amber");
  });

  it("marks a space the viewer cannot change as Read-only and offers no New menu", async () => {
    const readOnlyScopes = [
      {
        ...scopes[2],
        items: [item("folder", "p1", null, { title: "Old Project", system: true, can: { view: true, edit: false, organize: false, delete: false, share: false } }), scopes[2].items[1]],
      },
    ];
    await mountHub("/drive?scope=projects&folder=p1", { ...base, driveScopes: readOnlyScopes, spaces: SPACES });
    expect(q("space-read-only")!.textContent).toBe("Read-only");
    expect(q("drive-new-menu-projects")).toBeNull();
  });

  it("opens Past from the column, and Home again", async () => {
    await mountHub("/drive?scope=lab", { ...base, spaces: SPACES });
    await click("drive-space-past");
    expect(new URLSearchParams(search).get("scope")).toBe("past");
    expect(q("drive-past")).not.toBeNull();
    await click("drive-space-home");
    expect(new URLSearchParams(search).get("scope")).toBeNull();
    expect(q("drive-home")).not.toBeNull();
  });

  it("opens Trash as a page from the column, with how many are in it", async () => {
    await mountHub("/drive?scope=lab", { ...base, spaces: SPACES });
    expect(q("drive-space-trash")!.textContent).toBe("Trash1");
    await click("drive-space-trash");
    expect(new URLSearchParams(search).get("scope")).toBe("trash");
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(q("trash-item-t1")!.textContent).toContain("Old plan");
    expect(q("drive-space-trash")!.getAttribute("aria-current")).toBe("page");
  });

  it("offers New on Home, for My Drive", async () => {
    await mountHub("/drive", { ...base, spaces: SPACES });
    expect(q("drive-new-menu-mine")).not.toBeNull();
  });

  it("names the place once: no trail at a space's top level, and a trail from the space inside a folder", async () => {
    const nested = [{ ...scopes[1], items: [item("folder", "f1", null), item("doc", "d9", "f1")] }];
    await mountHub("/drive?scope=lab", { ...base, driveScopes: nested, spaces: SPACES });
    expect(q("drive-breadcrumb")).toBeNull();
    act(() => root!.unmount());
    container!.remove();
    await mountHub("/drive?scope=lab&folder=f1", { ...base, driveScopes: nested, spaces: SPACES });
    expect(q("drive-breadcrumb")!.textContent).toBe("Labfolder f1");
    expect(q("drive-crumb-root")).toBeNull();
  });

  it("navigates to a project space from the column", async () => {
    await mountHub("/drive", { ...base, spaces: SPACES });
    await click("drive-space-project-p1");
    expect(new URLSearchParams(search).get("scope")).toBe("projects");
    expect(new URLSearchParams(search).get("folder")).toBe("p1");
  });
});

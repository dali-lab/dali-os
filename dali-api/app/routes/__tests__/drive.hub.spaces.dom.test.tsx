// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, Outlet, useLocation, useNavigate } from "react-router";

vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: vi.fn() }));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true), redirectPartnerToPortal: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/drive/lib/drive-scopes.server", () => ({ loadDriveScopes: vi.fn() }));
vi.mock("~/drive/lib/drive-roots.server", () => ({ findHiringFolder: vi.fn() }));
vi.mock("~/drive/lib/space-data.server", () => ({ loadSpacesColumn: vi.fn() }));
vi.mock("~/drive/lib/drive-hub.server", () => ({
  loadProjectWorkspaces: vi.fn(),
  loadEducationWorkspaces: vi.fn(),
  loadAllDocTags: vi.fn(),
  loadItemTagIds: vi.fn(),
}));

const upload = vi.hoisted(() => ({ target: null as unknown }));
vi.mock("~/components/drive/useDriveFileUpload", async (orig) => {
  const real = await orig<typeof import("~/components/drive/useDriveFileUpload")>();
  return {
    ...real,
    useDriveFileUpload: (...args: Parameters<typeof real.useDriveFileUpload>) => {
      upload.target = args[0];
      return real.useDriveFileUpload(...args);
    },
  };
});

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
  go = useNavigate();
  return createElement("div", null, createElement(Outlet));
}

async function settle() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

let go: (to: string) => void = () => {};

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

describe("DriveHub spaces", () => {
  it("lands on Home when no scope is in the URL, with the spaces column beside it", async () => {
    await mountHub("/drive", { ...base, spaces: SPACES });
    expect(q("drive-spaces-column")).not.toBeNull();
    expect(q("drive-home")).not.toBeNull();
    expect(q("drive-space-home")!.getAttribute("aria-current")).toBe("page");
  });

  describe("acting on a Home card", () => {
    const can = { edit: true, organize: true, delete: true, share: true };
    const card = { id: "d1", kind: "doc", title: "doc d1", href: "/documents/d1", spaceLabel: "Lab", at: "2026-01-01T00:00:00Z", place: { scope: "lab", parentFolderId: null, can, favorited: false } };
    const empty = FETCHED["/api/drive/home"];
    const choose = async (label: string) => {
      await click("drive-item-actions-d1");
      await act(async () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((r) => r.textContent === label)!.click());
      await settle();
      await settle();
    };
    const homeLoads = () => vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/drive/home").length;
    beforeEach(() => {
      FETCHED["/api/drive/home"] = { meetings: [], recents: [card], starred: [] };
    });
    afterEach(() => {
      FETCHED["/api/drive/home"] = empty;
      delete FETCHED["/api/drive/items"];
    });

    it("opens the move picker on the drive the item is in", async () => {
      Element.prototype.scrollIntoView = () => {};
      await mountHub("/drive", { ...base, spaces: SPACES });
      await choose("Move to…");
      expect(document.querySelector('[role="dialog"]')?.textContent).toMatch(/^Move "doc d1".*Top level of Lab/);
    });

    it("renames through Drive's own rename and loads Home again", async () => {
      FETCHED["/api/drive/items"] = { title: "New name" };
      await mountHub("/drive", { ...base, spaces: SPACES });
      const before = homeLoads();
      await choose("Rename");
      const input = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
      expect(input.value).toBe("doc d1");
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "New name");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent === "Rename")!.click());
      await settle();
      await settle();
      const writes = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method && init.method !== "GET");
      expect(writes).toHaveLength(1);
      expect(`${writes[0][0]} ${writes[0][1]!.body}`).toMatch(/d1.*New name/);
      expect(homeLoads()).toBeGreaterThan(before);
    });
  });

  it("shows a folder made from Home in My Drive, with its name ready to type", async () => {
    const data = { ...base, spaces: SPACES, driveScopes: [{ ...scopes[0], items: [item("folder", "f9", null, { title: "New folder" })] }, ...scopes.slice(1)] };
    FETCHED["/api/notes"] = { id: "f9" };
    vi.stubGlobal("CSS", { escape: (v: string) => v });
    Element.prototype.scrollIntoView = () => {};
    await mountHub("/drive", data);
    await click("drive-new-menu-mine");
    await act(async () => document.querySelector<HTMLElement>('[data-testid="drive-new-folder-mine"]')!.closest<HTMLElement>('[role="menuitem"]')!.click());
    await settle();
    await settle();
    delete FETCHED["/api/notes"];
    expect(search).toContain("scope=mine");
    expect([...container!.querySelectorAll("input")].map((i) => i.value)).toContain("New folder");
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

describe("DriveHub: the address follows what the viewer does", () => {
  const tag = { id: "tagA", label: "Budget", color: null };
  const params = () => Object.fromEntries(new URLSearchParams(search));
  const selected = () => [...container!.querySelectorAll('[data-selected="true"]')].map((el) => el.getAttribute("data-item-id"));
  const buttonNamed = (label: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === label)!;
  const labDocs = [scopes[0], { ...scopes[1], items: [item("doc", "d1", null), item("doc", "d2", null)] }];

  beforeEach(() => {
    vi.stubGlobal("CSS", { escape: (v: string) => v });
    Element.prototype.scrollIntoView = () => {};
  });

  it("clears the type and the tag together and stays in the drive", async () => {
    await mountHub("/drive?scope=lab&type=file&tag=tagA", { ...base, spaces: SPACES, driveScopes: labDocs, allTags: [tag] });
    await act(async () => buttonNamed("Clear filters").click());
    await settle();
    expect(params().scope).toBe("lab");
    expect(params().type).toBeUndefined();
  });

  it("keeps the drive opened since the page loaded when a tag is picked", async () => {
    const driveScopes = [scopes[0], { ...scopes[1], items: [item("doc", "d1", null, { tags: [tag] })] }];
    await mountHub("/drive", { ...base, spaces: SPACES, driveScopes, allTags: [tag], itemTagIds: { d1: ["tagA"] } });
    await click("drive-space-lab");
    const chip = q("tag-dots")!.querySelector("button");
    await act(async () => chip!.click());
    await settle();
    expect(params()).toEqual({ scope: "lab", tag: "tagA" });
  });

  it("selects an item each time a link asks for it while Drive is already open", async () => {
    await mountHub("/drive?scope=lab&select=d1&term=all", { ...base, spaces: SPACES, driveScopes: labDocs });
    expect(selected()).toEqual(["d1"]);
    expect(params()).toEqual({ scope: "lab", term: "all" });
    await act(async () => go("/drive?scope=lab&select=d2"));
    await settle();
    expect(selected()).toEqual(["d2"]);
    expect(params()).toEqual({ scope: "lab" });
    await act(async () => go("/drive?scope=lab&select=d1"));
    await settle();
    expect(selected()).toEqual(["d1"]);
  });

  it("says a term has no projects instead of showing nothing", async () => {
    await mountHub("/drive?scope=projects&term=t9", { ...base, spaces: SPACES, driveScopes: scopes.slice(0, 2) });
    expect(container!.textContent).toContain("You have no projects in this term.");
  });
});

describe("DriveHub: what lands in the open project or course", () => {
  const group = (id: string, folderId: string) => ({ id, label: id, iconEmoji: null, items: [item("folder", folderId, null, { system: true }), item("folder", "sub", folderId)] });

  it.each(["projects", "projects-all"])("uploads into the open project from %s", async (scope) => {
    await mountHub(`/drive?scope=${scope}&folder=sub`, { ...base, spaces: SPACES, driveScopes: [group(scope, "p9")] });
    expect(upload.target).toEqual({ scope: { kind: "Project", projectId: "p9" }, folderPageId: "sub" });
  });

  it.each([
    ["the course itself", "o1", {}],
    ["a folder in the course", "sub", { targetParentPageId: "sub" }],
  ])("makes a document from a template in %s", async (_where, folder, parent) => {
    FETCHED["/api/page-templates"] = { templates: [{ id: "t1", title: "Kickoff", iconEmoji: null }] };
    await mountHub(`/drive?scope=education&folder=${folder}`, { ...base, spaces: SPACES, driveScopes: [group("education", "o1")] });
    await click("drive-new-menu-education");
    await act(async () => document.querySelector<HTMLElement>('[data-testid="drive-new-template"]')!.closest<HTMLElement>('[role="menuitem"]')!.click());
    await settle();
    await act(async () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.includes("Kickoff"))!.click());
    await settle();
    delete FETCHED["/api/page-templates"];
    const post = (vi.mocked(fetch).mock.calls as unknown as [string, RequestInit?][]).find(([, init]) => init?.method === "POST")!;
    expect(JSON.parse(post[1]!.body as string)).toEqual({ templatePageId: "t1", targetWorkspaceType: "EducationOffering", targetWorkspaceId: "o1", ...parent });
  });
});

describe("DriveHub: the item count", () => {
  it("counts the open folder, and goes away while a search shows something else", async () => {
    await mountHub("/drive?scope=lab", { ...base, spaces: SPACES });
    expect(container!.textContent).toContain("1 item");
    const input = container!.querySelector<HTMLInputElement>("input[type='search'], input[aria-label*='earch']")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "doc");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
    expect(container!.textContent).not.toContain("1 item");
  });
});

// @vitest-environment jsdom
import { appliedFilters, filterColumns, filterOptions, openFilter, pickFilter, removeFilter } from "~/components/__tests__/filter-bar-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { PlacesButton, SpacesColumn, type ActiveSpace } from "../SpacesColumn";
import { areaTint } from "~/lib/nav-areas";
import { HomePanel, recentMeta } from "../HomePanel";
import { PastPanel } from "../PastPanel";
import { SpaceEnd, SpaceLine, spaceTitle, useSpaceFacts, type HeaderSpace } from "../SpaceHeader";
import { SpaceTile } from "../SpaceTile";
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));
import type { HomeData, PastSpace, SpacesColumnData } from "~/drive/lib/space-ui";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(node: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(node);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const q = (id: string) => container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const all = (sel: string) => [...container.querySelectorAll<HTMLElement>(sel)];

function stubFetch(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (url: string) => {
    const key = String(url).split("?")[0];
    return new Response(JSON.stringify(routes[key] ?? {}), { status: key in routes ? 200 : 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const DATA: SpacesColumnData = {
  showCore: true,
  projects: [
    { id: "p1", name: "Bike Share", iconEmoji: null },
    { id: "p2", name: "Trail Maps", iconEmoji: "🗺" },
  ],
  allProjectsCount: 11,
  courses: [{ id: "c1", name: "Intro to Design", iconEmoji: null }],
  allCoursesCount: 7,
  pastCount: 5,
};

function column(data: SpacesColumnData, active: ActiveSpace = { kind: "home" }, handlers: Partial<Parameters<typeof SpacesColumn>[0]> = {}) {
  return createElement(SpacesColumn, { data, active, onHome: vi.fn(), onSpace: vi.fn(), onTemplates: vi.fn(), onPast: vi.fn(), onTrash: vi.fn(), ...handlers });
}

describe("SpacesColumn", () => {
  it("lists Home, My Drive, Lab, Core, projects, All projects with a count, courses, All courses with a count, Templates, Past with a count and Trash, in that order", async () => {
    await mount(column(DATA));
    const labels = all("nav button").map((b) => b.textContent!.replace(/\s+/g, " ").trim());
    expect(labels).toEqual([
      "Home",
      "My Drive",
      "Lab",
      "Core",
      "BBike Share",
      "🗺Trail Maps",
      "All projects11",
      "IIntro to Design",
      "All courses7",
      "Templates",
      "Past5",
      "Trash",
    ]);
    expect(container.textContent).toContain("Projects");
    expect(container.textContent).toContain("Courses");
    expect(container.textContent).not.toContain("Your projects");
  });

  it("hides the Core space from everyone but Core and Admin", async () => {
    await mount(column({ ...DATA, showCore: false }));
    expect(q("drive-space-core")).toBeNull();
    expect(q("drive-space-core-tag")).toBeNull();
  });

  it("leaves out the courses group when the viewer has no courses and no All courses", async () => {
    await mount(column({ ...DATA, courses: [], allCoursesCount: 0 }));
    expect(container.textContent).not.toContain("Courses");
    expect(q("drive-space-all-courses")).toBeNull();
  });

  it("keeps All courses for Core and Admin who teach nothing", async () => {
    await mount(column({ ...DATA, courses: [] }));
    expect(q("drive-space-all-courses")!.textContent).toContain("All courses");
  });

  it("lights the active row only and wears the area wash", async () => {
    await mount(column(DATA, { kind: "project", id: "p2" }));
    const lit = all("[aria-current='page']");
    expect(lit.map((el) => el.dataset.testid)).toEqual(["drive-space-project-p2"]);
    expect(lit[0].className).toContain("font-semibold");
    expect(q("drive-space-pill")!.className).toContain("var(--area-tint)");
    expect(q("drive-space-pill")!.className).toContain("transition-[top,height]");
  });

  it("has no highlight when no space is lit", async () => {
    await mount(column(DATA, { kind: "other" }));
    expect(q("drive-space-pill")).toBeNull();
  });

  it("reports what was picked", async () => {
    const onSpace = vi.fn();
    const onPast = vi.fn();
    const onTrash = vi.fn();
    const onHome = vi.fn();
    await mount(column(DATA, { kind: "home" }, { onSpace, onPast, onTrash, onHome }));
    const click = async (id: string) => act(async () => q(id)!.click());
    await click("drive-space-project-p1");
    await click("drive-space-course-c1");
    await click("drive-space-core");
    await click("drive-space-all-projects");
    await click("drive-space-all-courses");
    await click("drive-space-past");
    await click("drive-space-trash");
    await click("drive-space-home");
    expect(onSpace.mock.calls.map((c) => c[0])).toEqual([
      { kind: "project", id: "p1" },
      { kind: "course", id: "c1" },
      { kind: "core" },
      { kind: "all-projects" },
      { kind: "all-courses" },
    ]);
    expect(onPast).toHaveBeenCalledTimes(1);
    expect(onTrash).toHaveBeenCalledTimes(1);
    expect(onHome).toHaveBeenCalledTimes(1);
  });

  it("counts what is in Trash once that is known", async () => {
    await mount(column(DATA, { kind: "trash" }, { trashCount: "3" }));
    expect(q("drive-space-trash")!.textContent).toBe("Trash3");
    expect(q("drive-space-trash")!.getAttribute("aria-current")).toBe("page");
  });

  it("gives way to a button on a small screen, which opens the places and closes once one is picked", async () => {
    const onSpace = vi.fn();
    await mount(
      createElement(PlacesButton, {
        data: DATA, active: { kind: "lab" }, onHome: vi.fn(), onSpace, onTemplates: vi.fn(), onPast: vi.fn(), onTrash: vi.fn(),
        title: "Lab", line: "Everyone in the lab", icon: null,
      }),
    );
    expect(q("drive-places-button")!.textContent).toBe("LabEveryone in the lab");
    expect(q("drive-places-button")!.parentElement!.className).toContain("lg:hidden");
    await act(async () => q("drive-places-button")!.click());
    const dialog = document.querySelector("[role='dialog']")!;
    expect(dialog.textContent).toContain("Places");
    expect(dialog.querySelector("[data-modal-header]")!.parentElement!.classList).toContain("os-modal-card");
    expect(dialog.querySelector("nav")!.style.getPropertyValue("--area-tint")).toBe(areaTint("drive"));
    await act(async () => dialog.querySelector<HTMLElement>("[data-testid='drive-space-core']")!.click());
    expect(onSpace).toHaveBeenCalledWith({ kind: "core" });
    expect(document.querySelector("[role='dialog']")).toBeNull();
  });

  it("is 232px wide with its own right border and never part of the rail", async () => {
    await mount(column(DATA));
    expect(q("drive-spaces-column")!.className).toContain("w-[232px]");
    expect(q("drive-spaces-column")!.className).toContain("border-r");
    expect(q("drive-spaces-column")!.className.split(" ")).toEqual(expect.arrayContaining(["hidden", "lg:block"]));
  });
});

describe("SpaceTile", () => {
  it("shows the emoji, else the first letter, on a token fill", async () => {
    await mount(createElement("div", null, createElement(SpaceTile, { id: "a", name: "alpha", iconEmoji: null }), createElement(SpaceTile, { id: "b", name: "beta", iconEmoji: "🚲" })));
    const tiles = all("[data-testid='space-tile']");
    expect(tiles.map((t) => t.textContent)).toEqual(["A", "🚲"]);
    expect(tiles[0].className).toContain("--os-role-");
    expect(tiles[0].className).not.toMatch(/#[0-9a-f]{3,6}/i);
  });
});

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe("HomePanel", () => {
  const home = (over: Partial<HomeData> = {}): HomeData => ({ meetings: [], recents: [], starred: [], ...over });
  const mountHome = (data: HomeData) => {
    stubFetch({ "/api/drive/home": data, "/api/drive/preview": { url: "https://signed.example/thumb.png" } });
    return mount(createElement(MemoryRouter, null, createElement(HomePanel, { spaces: DATA.projects, onOpen: vi.fn() })));
  };

  it("titles the page Home and offers search with Type, Space, Owner and Modified filters", async () => {
    await mountHome(home());
    expect(container.querySelector("h1")!.textContent).toBe("Home");
    expect(container.querySelector("input[aria-label='Search everything in Drive']")).not.toBeNull();
    expect(await filterColumns()).toEqual(["Type", "Space", "Owner", "Modified"]);
  });

  it("shows an icon beside every type and every space in Filter", async () => {
    await mountHome(home());
    for (const [column, count] of [["Type", 6], ["Space", 4]] as const) {
      await openFilter(column);
      const options = [...document.querySelectorAll("[role=option]")];
      expect(options).toHaveLength(count);
      for (const o of options) expect(o.querySelector(".truncate")!.previousElementSibling, o.textContent!).not.toBeNull();
    }
  });

  const type = async (label: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label='${label}']`)!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void (await new Promise((r) => setTimeout(r, 350))));
  };
  const mountWithPeople = async (path = "/drive") => {
    const fetchMock = stubFetch({
      "/api/drive/home": home(),
      "/api/drive/home-search": { rows: [] },
      "/api/mentions/search": { members: [{ id: "u9", name: "Grace Hopper", handle: "grace", photoUrl: null }] },
      "/api/mentions/card": { member: { id: "u9", name: "Grace Hopper", handle: "grace", photoUrl: null } },
    });
    await mount(createElement(MemoryRouter, { initialEntries: [path] }, createElement(HomePanel, { spaces: [], onOpen: vi.fn() })));
    return () => fetchMock.mock.calls.map(([url]) => String(url));
  };

  it("finds a person by name under Owner, and searches only what they own", async () => {
    const urls = await mountWithPeople("/drive?q=budget");
    await openFilter("Owner");
    expect(filterOptions()).toEqual(["Owned by you", "Owned by others"]);
    await type("Search people", "hopper gr");
    expect(urls()).toContain("/api/mentions/search?q=hopper%20gr");
    const rows = [...document.querySelectorAll<HTMLElement>("[role=option]")];
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Grace Hopper");
    await act(async () => rows[0].click());
    await act(async () => void (await new Promise((r) => setTimeout(r, 350))));
    expect(appliedFilters()).toEqual({ Owner: "Grace Hopper" });
    expect(urls().some((u) => u.startsWith("/api/drive/home-search?") && u.includes("owner=u9"))).toBe(true);
  });

  it("names the person in a link that is already filtered to them", async () => {
    await mountWithPeople("/drive?f.owner=u9");
    expect(appliedFilters()).toEqual({ Owner: "Grace Hopper" });
    await removeFilter("Owner");
    expect(appliedFilters()).toEqual({});
  });

  it("still filters to your own items without looking anyone up", async () => {
    const urls = await mountWithPeople();
    expect(urls().some((u) => u.startsWith("/api/drive/home-search"))).toBe(false);
    await pickFilter("Owner", "Owned by you");
    expect(urls().filter((u) => u.startsWith("/api/drive/home-search"))).toEqual(["/api/drive/home-search?q=&type=all&space=all&owner=me&modified=any"]);
    expect(appliedFilters()).toEqual({ Owner: "Owned by you" });
    expect(urls().some((u) => u.startsWith("/api/mentions"))).toBe(false);
  });

  it("says so when the search itself fails", async () => {
    await mountHome(home());
    const input = container.querySelector<HTMLInputElement>("input[aria-label='Search everything in Drive']")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "budget");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void (await new Promise((r) => setTimeout(r, 350))));
    expect(container.textContent).toContain("Couldn't search Drive. Try again.");
    expect(container.querySelector("[aria-label='Searching']")).toBeNull();
  });

  it("holds the recent cards' place while Home loads, then shows document text with them", async () => {
    let answer!: (res: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))));
    await mount(createElement(MemoryRouter, null, createElement(HomePanel, { spaces: [], onOpen: vi.fn() })));
    expect(q("home-loading")!.children).toHaveLength(8);
    const recents = [{ id: "d1", kind: "doc", title: "Plan", href: "/documents/d1", spaceLabel: "Lab", at: hoursAgo(1), preview: { type: "text", lines: [{ kind: "text", text: "Ship the map" }] } }];
    await act(async () => {
      answer(new Response(JSON.stringify({ meetings: [], recents, starred: [] })));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(q("home-loading")).toBeNull();
    expect(q("home-recent-d1")!.textContent).toContain("Ship the map");
  });

  it("hides the meetings section when there are none", async () => {
    await mountHome(home());
    expect(q("home-meetings")).toBeNull();
    expect(container.textContent).not.toContain("For your next meetings");
  });

  it("shows meetings with their space tile, time and linked docs", async () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    await mountHome(
      home({
        meetings: [
          {
            id: "m1",
            title: "Sprint review",
            startsAt: soon,
            space: { id: "p1", name: "Bike Share", iconEmoji: null },
            docs: [{ id: "n1", title: "Notes", href: "/documents/n1" }, { id: "n2", title: "Agenda", href: "/documents/n2" }],
          },
        ],
      }),
    );
    expect(container.textContent).toContain("For your next meetings");
    expect(q("home-meeting-m1")!.textContent).toContain("Sprint review");
    expect(q("home-meeting-when")!.textContent).toMatch(/^(Today|Tomorrow),/);
    expect(all("[data-testid^='home-meeting-doc-']")).toHaveLength(2);
    expect(q("space-tile")).not.toBeNull();
  });

  it("shows recent cards with space and edit time, a drawn preview for documents and a thumbnail for images", async () => {
    await mountHome(
      home({
        recents: [
          { id: "d1", kind: "doc", title: "Plan", href: "/documents/d1", spaceLabel: "Bike Share", at: hoursAgo(1), activity: "edited" },
          { id: "f1", kind: "file", title: "photo.png", href: "/documents/file/f1", spaceLabel: "Lab", at: hoursAgo(5), contentType: "image/png" },
          { id: "f2", kind: "file", title: "data.csv", href: "/documents/file/f2", spaceLabel: "Lab", at: hoursAgo(6), contentType: "text/csv" },
        ],
      }),
    );
    expect(q("home-recent-d1")!.textContent).toContain("Bike Share, 1 hour ago");
    expect(q("home-recent-d1")!.querySelector("p .truncate")!.textContent).toBe("Bike Share,");
    expect(q("home-recent-d1")!.querySelector("[data-testid='drawn-preview']")).not.toBeNull();
    const img = q("home-recent-f1")!.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://signed.example/thumb.png");
    expect(q("home-recent-f1")!.querySelector("[data-testid='image-placeholder']")).not.toBeNull();
    await act(async () => {
      img.dispatchEvent(new Event("load"));
    });
    expect(q("home-recent-f1")!.querySelector("[data-testid='image-placeholder']")).toBeNull();
    expect(q("home-recent-f2")!.querySelector("img")).toBeNull();
  });

  it("says when each was last touched, and response counts for forms that have some", async () => {
    await mountHome(
      home({
        recents: [
          { id: "o1", kind: "doc", title: "Notes", href: "/documents/o1", spaceLabel: "Lab", at: hoursAgo(2), activity: "opened" },
          { id: "u1", kind: "file", title: "brief.pdf", href: "/documents/file/u1", spaceLabel: "My Drive", at: hoursAgo(3), contentType: "application/pdf", activity: "added" },
          { id: "fm1", kind: "form", title: "Sign-up", href: "/forms/edit/fm1", spaceLabel: "Intro to UX", at: hoursAgo(4), activity: "edited", responses: 12 },
          { id: "fm2", kind: "form", title: "Poll", href: "/forms/edit/fm2", spaceLabel: "Lab", at: hoursAgo(5), activity: "edited", responses: 1 },
        ],
      }),
    );
    expect(q("home-recent-o1")!.textContent).toContain("Lab, 2 hours ago");
    expect(q("home-recent-u1")!.textContent).toContain("My Drive, 3 hours ago");
    expect(q("home-recent-fm1")!.textContent).toContain("Intro to UX, 12 responses");
    expect(q("home-recent-fm2")!.textContent).toContain("Lab, 1 response");
    expect(recentMeta({ id: "z", kind: "form", title: "", href: "", spaceLabel: "", at: hoursAgo(1), responses: 0 })).toBe("1 hour ago");
  });

  it("says what Recent and Favorites are for when they are empty", async () => {
    await mountHome(home());
    expect(q("home-recents")!.textContent).toContain("Nothing opened yet");
    expect(q("home-recents")!.textContent).toContain("Documents and files you open or edit show up here.");
    expect(q("home-recents")!.querySelector('[data-empty-state-art="recent"]')).not.toBeNull();
    expect(q("home-favorites")!.textContent).toBe(
      "FavoritesNo favorites yet. Documents you add from their top bar or the Drive menu show up here.",
    );
  });

  it("lists favorites with their space and date, and opens them", async () => {
    const onOpen = vi.fn();
    stubFetch({ "/api/drive/home": home({ starred: [{ id: "s1", kind: "doc", title: "Handbook", href: "/documents/s1", spaceLabel: "Lab", at: hoursAgo(48) }] }) });
    await mount(createElement(MemoryRouter, null, createElement(HomePanel, { spaces: [], onOpen })));
    expect(q("home-favorite-s1")!.textContent).toContain("Handbook");
    expect(q("home-favorite-s1")!.textContent).toContain("Lab");
    await act(async () => q("home-favorite-s1")!.click());
    expect(onOpen).toHaveBeenCalledWith("/documents/s1");
  });

  it("marks a favorite with its own emoji, or its type icon, not a star", async () => {
    stubFetch({
      "/api/drive/home": home({
        starred: [
          { id: "s1", kind: "doc", title: "Handbook", iconEmoji: "📘", href: "/documents/s1", spaceLabel: "Lab", at: hoursAgo(48) },
          { id: "s2", kind: "slides", title: "Deck", href: "/slides/s2", spaceLabel: "Lab", at: hoursAgo(48) },
        ],
      }),
    });
    await mount(createElement(MemoryRouter, null, createElement(HomePanel, { spaces: [], onOpen: vi.fn() })));
    const icon = (id: string) => q(`home-favorite-${id}`)!.querySelector("[data-testid='home-row-icon']")!;
    expect(icon("s1").textContent).toBe("📘");
    expect(icon("s2").querySelector("svg")!.getAttribute("class")).toContain("lucide-presentation");
    expect(q("home-favorites")!.querySelector(".lucide-star")).toBeNull();
  });

  it("has no lab summaries or counts of other people's work", async () => {
    await mountHome(home());
    expect(container.textContent).not.toMatch(/\d+ (members|people|documents|edits)/i);
  });
});

describe("PastPanel", () => {
  const spaces: PastSpace[] = [
    { id: "a", kind: "project", name: "Alpha", iconEmoji: null, endedTerm: "26S", endedSortKey: 262, mine: true, members: 7, items: 42, scope: "projects" },
    { id: "b", kind: "course", name: "Intro", iconEmoji: null, endedTerm: "26S", endedSortKey: 262, mine: false, members: 18, items: 3, scope: "education" },
    { id: "c", kind: "project", name: "Beta", iconEmoji: null, endedTerm: "25F", endedSortKey: 254, mine: false, members: 4, items: 9, scope: "projects-all" },
  ];
  const mountPast = (onOpenSpace = vi.fn()) => {
    stubFetch({ "/api/drive/past": { spaces } });
    return mount(createElement(MemoryRouter, null, createElement(PastPanel, { onOpenSpace })));
  };
  const pick = async (column: string, optionText: string) => {
    await act(async () => container.querySelector<HTMLElement>("[data-testid='past-filters'] button[aria-haspopup='dialog']")!.click());
    const item = [...document.querySelectorAll<HTMLElement>("[data-column]")].find((o) => o.textContent?.trim().startsWith(column))!;
    await act(async () => item.click());
    const option = [...document.querySelectorAll<HTMLElement>("[role='option']")].find((o) => o.textContent?.startsWith(optionText))!;
    await act(async () => option.click());
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
  };
  const shown = () => all("[data-testid^='past-space-']").map((e) => e.dataset.testid);

  it("explains the page and groups spaces by the term they ended in", async () => {
    await mountPast();
    expect(container.querySelector("h1")!.textContent).toBe("Past");
    expect(container.textContent).toContain("Spaces from projects and courses that have ended. You can open, search and copy anything here, but nothing can be edited.");
    expect(q("past-group-26S")!.textContent).toContain("Ended 26S");
    expect(q("past-group-26S")!.textContent).toContain("2 spaces");
    expect(q("past-group-25F")!.textContent).toContain("1 space");
    expect(container.innerHTML.indexOf("past-group-26S")).toBeLessThan(container.innerHTML.indexOf("past-group-25F"));
  });

  it("words each row and marks it read-only", async () => {
    await mountPast();
    expect(q("past-space-a")!.textContent).toContain("Project, you were on the team, 42 items");
    expect(q("past-space-a")!.textContent).toContain("Project team, 7");
    expect(q("past-space-a")!.textContent).toContain("Read-only");
    expect(q("past-space-b")!.textContent).toContain("Course members, 18");
  });

  it("filters by term, kind and membership, and shows how many are left", async () => {
    await mountPast();
    expect(q("past-filters")!.textContent).toContain("3 spaces");
    await pick("Term", "25F");
    expect(shown()).toEqual(["past-space-c"]);
    expect(q("past-filters")!.textContent).toContain("1 of 3 spaces");
  });

  it("filters by kind and by membership together", async () => {
    await mountPast();
    await pick("Kind", "Projects");
    expect(shown()).toEqual(["past-space-a", "past-space-c"]);
    await pick("Membership", "Mine");
    expect(shown()).toEqual(["past-space-a"]);
  });

  it("opens a space", async () => {
    const onOpenSpace = vi.fn();
    await mountPast(onOpenSpace);
    await act(async () => q("past-space-c")!.click());
    expect(onOpenSpace).toHaveBeenCalledWith(spaces[2]);
  });

  it("tells no past spaces apart from filters that match none", async () => {
    stubFetch({ "/api/drive/past": { spaces: [] } });
    await mount(createElement(MemoryRouter, null, createElement(PastPanel, { onOpenSpace: vi.fn() })));
    expect(container.textContent).toContain("No past spaces yet");
    act(() => root.unmount());
    container.remove();
    stubFetch({ "/api/drive/past": { spaces } });
    await mount(createElement(MemoryRouter, { initialEntries: ["/?q=zzz"] }, createElement(PastPanel, { onOpenSpace: vi.fn() })));
    expect(container.textContent).toContain("No past spaces match");
    await act(async () => all("button").find((b) => b.textContent === "Clear filters")!.click());
    expect(shown()).toHaveLength(3);
  });
});

describe("a space's line", () => {
  const facts = {
    kind: "project",
    name: "Bike Share",
    iconEmoji: null,
    startTerm: "26F",
    partnerName: "Hanover Parks",
    members: [
      { id: "u1", name: "Ada Lovelace", photoUrl: null },
      { id: "u2", name: "Bo Kim", photoUrl: null },
      { id: "u3", name: "Cy Roe", photoUrl: null },
      { id: "u4", name: "Di Fox", photoUrl: null },
    ],
    memberCount: 6,
  };
  const project: HeaderSpace = { kind: "project", id: "p1", name: "Bike Share", iconEmoji: null };
  function Line({ space, readOnly = false }: { space: HeaderSpace; readOnly?: boolean }) {
    const loaded = useSpaceFacts(space);
    return createElement("div", null, createElement(SpaceLine, { space, facts: loaded }), createElement(SpaceEnd, { facts: loaded, readOnly }));
  }

  it("shows the facts and who is in it", async () => {
    const fetchMock = stubFetch({ "/api/drive/space": facts });
    await mount(createElement(Line, { space: project }));
    expect(spaceTitle(project)).toBe("Bike Share");
    expect(q("space-subtitle")!.textContent).toBe("Project space, started 26F, partner Hanover Parks");
    expect(q("space-members-chip")!.textContent).toContain("Project team, 6");
    expect(String(fetchMock.mock.calls[0][0])).toContain("kind=project");
    expect(String(fetchMock.mock.calls[0][0])).toContain("id=p1");
  });

  it("shows at most three avatars and lists the members in a popover", async () => {
    stubFetch({ "/api/drive/space": facts });
    await mount(createElement(Line, { space: project }));
    expect(q("space-members-chip")!.querySelectorAll("img, div.rounded-full").length).toBeLessThanOrEqual(3);
    await act(async () => q("space-members-chip")!.click());
    const list = document.querySelector("[data-testid='space-members-list']")!;
    expect(list.textContent).toContain("Ada Lovelace");
    expect(list.textContent).toContain("Di Fox");
    expect(list.textContent).toContain("and 2 more");
    expect(list.parentElement!.className).toContain("bg-os-raised");
  });

  it("says Read-only for a space the viewer cannot change", async () => {
    stubFetch({ "/api/drive/space": facts });
    await mount(createElement(Line, { space: project, readOnly: true }));
    expect(q("space-read-only")!.textContent).toBe("Read-only");
  });

  it("gives My Drive and Lab their fixed line without asking the server", async () => {
    const fetchMock = stubFetch({});
    const mine: HeaderSpace = { kind: "mine", id: null, name: "Me", iconEmoji: null };
    await mount(createElement(Line, { space: mine }));
    expect(spaceTitle(mine)).toBe("My Drive");
    expect(q("space-subtitle")!.textContent).toBe("Only you");
    expect(q("space-members-chip")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives Core its line and who is in it", async () => {
    stubFetch({ "/api/drive/space": { kind: "core", name: "Core", iconEmoji: null, startTerm: null, partnerName: null, members: [], memberCount: 9 } });
    await mount(createElement(Line, { space: { kind: "core", id: null, name: "Core", iconEmoji: null } }));
    expect(q("space-subtitle")!.textContent).toBe("Core and Admin");
    expect(q("space-members-chip")!.textContent).toContain("Core, 9");
  });
});

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
});

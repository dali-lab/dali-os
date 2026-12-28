// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { typeInto } from "~/test-utils/render";
import { createRoot, type Root } from "react-dom/client";
import { Outlet, createRoutesStub } from "react-router";
import { NotebookRail, NotebookRailToggle, NoteLocationLine, type NotebookView } from "~/components/notebooks/NotebookRail";
import { NotebookPicker } from "~/components/notebooks/NotebookPicker";
import { NOTEBOOK_RAIL_COLLAPSED_KEY, useNotebookRailState } from "~/components/notebooks/use-rail-collapsed";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

vi.setSystemTime(new Date("2026-10-15T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const notebook: NotebookView = {
  id: "nb1",
  title: "Weekly sync",
  canEdit: true,
  canManage: true,
  workspaceType: "Lab",
  workspaceId: null,
  folderId: null,
  templateId: null,
  projectId: null,
  nextNotes: [],
  tabs: [
    { id: "nb1", label: "Oct 6", meeting: "Weekly sync", isNote: true, week: null, date: null },
    { id: "p2", label: "Oct 13", meeting: "Weekly sync", isNote: true, week: null, date: null },
    { id: "p3", label: "Agenda", meeting: null, isNote: false, week: null, date: null },
  ],
};

let container: HTMLDivElement;
let root: Root;
let posts: Array<{ url: string; body: unknown }>;
let calendarPosts: Array<Record<string, unknown>>;

function tick() {
  return act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

async function mount(element: () => ReturnType<typeof createElement>) {
  const Stub = createRoutesStub([
    {
      Component: () => createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(Outlet))),
      children: [
        { path: "/", Component: () => element() },
        { path: "/documents/:id", Component: () => createElement("p", null, "opened") },
        { path: "/drive", Component: () => createElement("p", null, "drive") },
        {
          path: "/calendar",
          action: async ({ request }) => {
            calendarPosts.push(Object.fromEntries(await request.formData()));
            return { notePageId: null };
          },
        },
      ],
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  await tick();
}

const rail = (overrides: Partial<NotebookView> = {}) =>
  mount(() => createElement(NotebookRail, { notebook: { ...notebook, ...overrides }, currentId: "nb1" }));

const nav = () => container.querySelector("nav") as HTMLElement;
const byLabel = (label: string) => document.body.querySelector(`[aria-label="${label}"]`) as HTMLElement | null;

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  await tick();
}

async function menuItem(trigger: string, item: string) {
  const button =
    byLabel(trigger) ?? [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === trigger);
  await click(button!);
  const found = [...document.body.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes(item));
  expect(found).toBeTruthy();
  await click(found!);
}

function type(input: HTMLInputElement, value: string) {
  return act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function key(el: Element, k: string) {
  return act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  posts = [];
  calendarPosts = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body as string);
        posts.push({ url, body });
        return new Response(JSON.stringify(body.intent === "new-note" ? { ok: true, id: "note9" } : { ok: true }));
      }
      if (url.startsWith("/api/page-templates")) return new Response(JSON.stringify({ templates: [] }));
      if (url.startsWith("/api/notebooks")) return new Response(JSON.stringify({ notebooks: [] }));
      return new Response(JSON.stringify({ results: [] }));
    }),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("NotebookRail dialogs", () => {
  it("renders Add an existing document outside the sticky nav", async () => {
    await rail();
    await menuItem("Add", "Existing document");
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Add an existing document");
    expect(nav().contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
  });

  it("renders Notebook template outside the sticky nav", async () => {
    await rail();
    await menuItem("Notebook options", "Set template");
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Notebook template");
    expect(nav().contains(dialog)).toBe(false);
  });

  it("renders Merge into outside the sticky nav", async () => {
    await rail();
    await menuItem("Notebook options", "Merge into");
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("Merge into");
    expect(nav().contains(dialog)).toBe(false);
  });

  it("renders the notebook picker in the document body, not where it is mounted", async () => {
    await mount(() => createElement(NotebookPicker, { open: true, onClose: () => {}, onPick: () => {} }));
    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(container.contains(dialog)).toBe(false);
  });
});

describe("NotebookRail title", () => {
  const input = () => byLabel("Notebook title") as HTMLInputElement;

  it("is a text field without a native tooltip or a button", async () => {
    await rail();
    expect(input().tagName).toBe("INPUT");
    expect(input().value).toBe("Weekly sync");
    expect(input().hasAttribute("title")).toBe(false);
    expect(input().className).toContain("cursor-text");
    expect(input().className).toContain("os-input--quiet");
    expect(container.querySelector('button[title]')).toBeNull();
  });

  it("doesn't rename on the Enter that accepts a composed word", async () => {
    await rail();
    await type(input(), "かん");
    input().focus();
    await act(async () => void input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true })));
    await tick();
    expect(document.activeElement).toBe(input());
    expect(posts).toEqual([]);
  });

  it("renames on Enter", async () => {
    await rail();
    await type(input(), "  Standup  ");
    input().focus();
    await key(input(), "Enter");
    await tick();
    expect(posts).toEqual([{ url: "/api/documents/nb1", body: { title: "Standup" } }]);
  });

  it("renames on blur", async () => {
    await rail();
    input().focus();
    await type(input(), "Standup");
    await act(async () => input().blur());
    await tick();
    expect(posts).toEqual([{ url: "/api/documents/nb1", body: { title: "Standup" } }]);
  });

  it("reverts on Escape without sending", async () => {
    await rail();
    input().focus();
    await type(input(), "Standup");
    await key(input(), "Escape");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(posts).toEqual([]);
    expect(input().value).toBe("Weekly sync");
  });

  it("reverts an empty value without sending", async () => {
    await rail();
    input().focus();
    await type(input(), "   ");
    await act(async () => input().blur());
    await tick();
    expect(posts).toEqual([]);
    expect(input().value).toBe("Weekly sync");
  });

  it("does not send an unchanged title", async () => {
    await rail();
    input().focus();
    await act(async () => input().blur());
    await tick();
    expect(posts).toEqual([]);
  });

  it("shows read-only viewers plain text", async () => {
    await rail({ canEdit: false, canManage: false });
    expect(byLabel("Notebook title")).toBeNull();
    expect(nav().querySelector("p")?.textContent).toBe("Weekly sync");
  });
});

describe("NotebookRail manage authority", () => {
  const openMenu = async (label: string) => {
    const button =
      byLabel(label) ?? [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);
    await click(button!);
    return [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim());
  };

  it("lets an editor who cannot manage add but not restructure", async () => {
    await rail({ canManage: false });
    expect(byLabel("Notebook options")).toBeNull();
    expect(byLabel("Options for Oct 6")).toBeNull();
    expect(byLabel("Notebook title")).toBeNull();
    expect(nav().querySelector("p")?.textContent).toBe("Weekly sync");
    expect(await openMenu("Add")).toContain("Existing document…");
  });

  it("shows every structure item to a manager", async () => {
    await rail();
    expect(await openMenu("Notebook options")).toEqual(["Set template…", "Merge into…", "Dissolve", "Move to trash"]);
    expect(byLabel("Notebook title")).toBeTruthy();
    expect(await openMenu("Options for Oct 6")).toEqual(
      expect.arrayContaining(["Detach from meeting", "Remove from notebook"]),
    );
  });
});

describe("NotebookRail move a note to Trash", () => {
  const confirm = () =>
    click([...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === "Move to trash",
    )!);

  it("offers Move to trash on each note and asks first", async () => {
    await rail();
    await menuItem("Options for Agenda", "Move to trash");
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Move “Agenda” to Trash?");
    expect(posts).toEqual([]);
  });

  it("trashes the open note and opens the next one", async () => {
    await rail();
    await menuItem("Options for Oct 6", "Move to trash");
    await confirm();
    expect(posts).toEqual([{ url: "/api/notebooks/nb1", body: { intent: "trash-note", pageId: "nb1" } }]);
    expect(container.textContent).toContain("opened");
  });

  it("stays on the open note when another note is trashed", async () => {
    await rail();
    await menuItem("Options for Agenda", "Move to trash");
    await confirm();
    expect(posts).toEqual([{ url: "/api/notebooks/nb1", body: { intent: "trash-note", pageId: "p3" } }]);
    expect(container.textContent).not.toContain("opened");
    expect(container.textContent).not.toContain("drive");
  });

  it("goes to the Drive when the notebook went with its last note", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, notebookTrashed: true })));
    await rail({ tabs: [notebook.tabs[2]] });
    await menuItem("Options for Agenda", "Move to trash");
    await confirm();
    expect(container.textContent).toContain("drive");
  });

  it("keeps the note when the dialog is cancelled", async () => {
    await rail();
    await menuItem("Options for Agenda", "Move to trash");
    await click([...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent?.trim() === "Cancel",
    )!);
    expect(posts).toEqual([]);
  });
});

describe("NotebookRail note date", () => {
  const button = (label: string) =>
    [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === label)!;
  const dialog = () => document.body.querySelector('[role="dialog"]');
  const dated = () => rail({
    tabs: notebook.tabs.map((tab) => tab.id === "p3" ? { ...tab, date: "2026-10-14" } : tab),
  });

  it("sets an undated note using the calendar and closes the modal after saving", async () => {
    await rail();
    await menuItem("Options for Agenda", "Set date");
    expect(dialog()?.textContent).toContain("When did this note happen?");
    expect(nav().contains(dialog())).toBe(false);
    expect(button("Save").disabled).toBe(true);
    expect(button("Clear date").disabled).toBe(true);
    await click(byLabel("Note date")!);
    const day = document.body.querySelector<HTMLButtonElement>("button[data-day]")!;
    const date = day.dataset.day;
    await click(day);
    await click(button("Save"));
    expect(posts).toEqual([{ url: "/api/pages/p3/date", body: { date } }]);
    expect(dialog()).toBeNull();
  });

  it("prefills an existing date and lets the manager change it", async () => {
    await dated();
    await menuItem("Options for Agenda", "Change date");
    expect(byLabel("Note date")?.textContent).toContain("Oct 14");
    await click(byLabel("Note date")!);
    await click(document.body.querySelector('[data-day="2026-10-20"]')!);
    await click(button("Save"));
    expect(posts).toEqual([{ url: "/api/pages/p3/date", body: { date: "2026-10-20" } }]);
    expect(dialog()).toBeNull();
  });

  it("clears an existing date", async () => {
    await dated();
    await menuItem("Options for Agenda", "Change date");
    await click(button("Clear date"));
    expect(posts).toEqual([{ url: "/api/pages/p3/date", body: { date: null } }]);
    expect(dialog()).toBeNull();
  });

  it("cancels without saving", async () => {
    await rail();
    await menuItem("Options for Agenda", "Set date");
    await click(button("Cancel"));
    expect(posts).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it("keeps the modal usable when the server refuses the change", async () => {
    await dated();
    await menuItem("Options for Agenda", "Change date");
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "You can't manage this notebook" }), { status: 403 }));
    await click(button("Save"));
    expect(dialog()).toBeTruthy();
    expect(button("Save").disabled).toBe(false);
    expect(document.body.textContent).toContain("You can't manage this notebook");
  });

  it("does not offer a date override on a meeting-linked note", async () => {
    await rail();
    await click(byLabel("Options for Oct 6")!);
    const items = [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
    expect(items).toContain("Detach from meeting");
    expect(items).not.toContain("Set date…");
    expect(items).not.toContain("Change date…");
  });
});

describe("NotebookRail collapse", () => {
  const strip = () => container.querySelector('[data-testid="notebook-rail-strip"]');
  // The page mounts the rail and the button that opens it on one shared state.
  const railPage = () =>
    mount(() => {
      const state = useNotebookRailState();
      return createElement(
        "div",
        null,
        createElement(NotebookRailToggle, { count: 3, rail: state }),
        createElement(NotebookRail, { notebook, currentId: "nb1", rail: state }),
      );
    });

  it("starts expanded with a Hide tabs button and no button above the title", async () => {
    await railPage();
    expect(strip()).toBeNull();
    expect(byLabel("Hide tabs")).toBeTruthy();
    expect(window.localStorage.getItem(NOTEBOOK_RAIL_COLLAPSED_KEY)).toBeNull();
  });

  it("only offers Hide tabs at lg and up", async () => {
    await railPage();
    expect(byLabel("Hide tabs")!.className).toContain("hidden");
    expect(byLabel("Hide tabs")!.className).toContain("lg:inline-flex");
  });

  it("collapses to the button, hides the rail at lg and up, and remembers it", async () => {
    await railPage();
    await click(byLabel("Hide tabs")!);
    expect(strip()).toBeTruthy();
    expect(nav().className).toContain("lg:hidden");
    expect(window.localStorage.getItem("dali:notebook-rail:collapsed")).toBe("1");
  });

  it("expands again from the button, clears the key, and slides the card in", async () => {
    window.localStorage.setItem(NOTEBOOK_RAIL_COLLAPSED_KEY, "1");
    await railPage();
    expect(nav().className).not.toContain("os-enter-slide-left");
    await click(byLabel("Show 3 tabs")!);
    expect(strip()).toBeNull();
    expect(window.localStorage.getItem(NOTEBOOK_RAIL_COLLAPSED_KEY)).toBeNull();
    expect(nav().className).not.toContain("lg:hidden");
    expect(nav().className).toContain("os-enter-slide-left");
  });

  it("does not play the slide on a plain page load, expanded or not", async () => {
    await railPage();
    expect(nav().className).not.toContain("os-enter-slide-left");
  });

  it("renders the button on first load when the key is 1, with the tab count", async () => {
    window.localStorage.setItem(NOTEBOOK_RAIL_COLLAPSED_KEY, "1");
    await railPage();
    expect(strip()).toBeTruthy();
    expect(container.querySelector('[data-testid="notebook-rail-count"]')?.textContent).toBe("3");
  });

  it("is one button holding the list glyph and the count, in the flow rather than overflowing the rail", async () => {
    window.localStorage.setItem(NOTEBOOK_RAIL_COLLAPSED_KEY, "1");
    await railPage();
    const pill = byLabel("Show 3 tabs")!;
    expect(pill.querySelector("svg.lucide-list")).toBeTruthy();
    expect(pill.querySelector('[data-testid="notebook-rail-count"]')?.textContent).toBe("3");
    expect(strip()!.querySelectorAll("button")).toHaveLength(1);
    // One surface: nothing inside the pill paints its own background.
    for (const el of pill.querySelectorAll("*")) expect(el.className.toString()).not.toMatch(/\bbg-/);
    // It used to overflow a zero-width rail, where the article covered its right half.
    expect(nav().contains(strip())).toBe(false);
    expect(nav().className).not.toContain("lg:w-0");
  });

  it("is only a button at lg and up, where the rail is a column", async () => {
    window.localStorage.setItem(NOTEBOOK_RAIL_COLLAPSED_KEY, "1");
    await railPage();
    expect(strip()!.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(strip()!.className).toContain("lg:flex");
  });

  it("keeps the card while expanded, dropped by the canvas's top padding so the two tops line up", async () => {
    await railPage();
    expect(nav().className).toContain("bg-card");
    expect(nav().className).toContain("lg:mt-4");
    expect(nav().className).toContain("lg:w-60");
    expect(nav().className).not.toContain("lg:hidden");
  });

  it("ignores any other stored value", async () => {
    window.localStorage.setItem(NOTEBOOK_RAIL_COLLAPSED_KEY, "0");
    await railPage();
    expect(strip()).toBeNull();
  });

  it("keeps the tabs in the document below lg, hiding the rail only at lg and up", async () => {
    window.localStorage.setItem(NOTEBOOK_RAIL_COLLAPSED_KEY, "1");
    await railPage();
    const list = nav().querySelector("ul")!;
    expect(list.querySelectorAll("a")).toHaveLength(3);
    expect(nav().className).toContain("lg:hidden");
    expect(nav().className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it("still works on its own, keeping its own state, when nothing shares one", async () => {
    await rail();
    await click(byLabel("Hide tabs")!);
    expect(nav().className).toContain("lg:hidden");
  });
});

describe("NotebookRail tab list", () => {
  const items = () => [...nav().querySelectorAll("li")];
  const linkOf = (li: Element) => li.querySelector("a")!;

  it("draws every tab as a squared row with no glyph, the open one tinted", async () => {
    await rail();
    const [open, ...rest] = items().filter((li) => li.querySelector("a"));
    expect(linkOf(open).getAttribute("aria-current")).toBe("page");
    expect(open.className).toContain("rounded-os-item");
    expect(open.getAttribute("data-current")).toBe("true");
    expect(open.className).not.toContain("bg-os-accent-ink/25");
    expect(document.querySelector('[data-testid="notebook-rail-mark"]')!.className).toContain("bg-os-accent-ink/25");
    expect(linkOf(open).className).toContain("text-os-accent-ink");
    expect(linkOf(open).querySelector("svg")).toBeNull();
    expect(rest).toHaveLength(2);
    for (const li of rest) {
      expect(li.className).toContain("rounded-os-item");
      expect(li.className).not.toContain("bg-os-accent-ink/25");
      expect(linkOf(li).getAttribute("aria-current")).toBeNull();
      expect(linkOf(li).querySelector("svg")).toBeNull();
    }
  });

  it("keeps the meeting name under a note's label", async () => {
    await rail();
    expect(items()[0].textContent).toContain("Oct 6");
    expect(items()[0].textContent).toContain("Weekly sync");
    expect(items()[2].textContent).toBe("Agenda");
  });

  it("keeps the open tab's ⋮ visible and reveals the others on hover", async () => {
    await rail();
    const open = byLabel("Options for Oct 6")!;
    const other = byLabel("Options for Oct 13")!;
    expect(open.className).not.toContain("lg:opacity-0");
    expect(other.className).toContain("lg:opacity-0");
    expect(other.className).toContain("lg:group-hover:opacity-100");
    expect(open.querySelector("svg.lucide-ellipsis-vertical")).toBeTruthy();
  });

  it("puts the title and the options on the header row, with no Add there", async () => {
    await rail();
    const header = nav().querySelector("input[aria-label='Notebook title']")!.parentElement!;
    expect(header.querySelector("[aria-label='Notebook options']")).toBeTruthy();
    expect(header.querySelector("[aria-label='Hide tabs']")).toBeTruthy();
    expect([...header.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Add")).toBe(false);
  });

  it("closes the tab list with an Add row", async () => {
    await rail();
    const last = items().at(-1)!;
    expect(last.querySelector("a")).toBeNull();
    const add = last.querySelector("button")!;
    expect(add.textContent?.trim()).toBe("Add");
    expect(add.querySelector("svg.lucide-plus")).toBeTruthy();
  });
});

describe("NotebookRail week dividers", () => {
  const dividers = () => [...nav().querySelectorAll("[data-testid='notebook-rail-week']")];
  const weeks = [
    { id: "nb1", label: "Oct 23", meeting: null, isNote: true, week: "Week 7", date: null },
    { id: "p2", label: "Oct 20", meeting: null, isNote: true, week: "Week 7", date: null },
    { id: "p3", label: "Oct 16", meeting: null, isNote: true, week: "Week 6", date: null },
    { id: "p4", label: "Oct 6", meeting: null, isNote: true, week: "Week 5", date: null },
  ];

  it("labels each run of tabs from the same week once, in the order the tabs come", async () => {
    await rail({ tabs: weeks });
    expect(dividers().map((d) => d.textContent)).toEqual(["Week 7", "Week 6", "Week 5"]);
  });

  it("puts each divider directly above the first tab of its week", async () => {
    await rail({ tabs: weeks });
    const rows = [...nav().querySelectorAll("ul > li")].map((li) => li.textContent?.trim());
    expect(rows).toEqual(["Week 7", "Oct 23", "Oct 20", "Week 6", "Oct 16", "Week 5", "Oct 6", "Add"]);
  });

  it("draws no divider for undated tabs", async () => {
    await rail({
      tabs: [{ id: "a", label: "Agenda", meeting: null, isNote: false, week: null, date: null }, ...weeks.slice(0, 1)],
    });
    expect(dividers().map((d) => d.textContent)).toEqual(["Week 7"]);
  });

  it("draws no dividers when no tab has a week", async () => {
    await rail();
    expect(dividers()).toHaveLength(0);
  });

  const spaced = () => dividers().map((d) => d.className.split(" ").includes("pt-3"));

  it("spaces every divider off the tabs above it, except a divider on the first row", async () => {
    await rail({ tabs: weeks });
    expect(spaced()).toEqual([false, true, true]);
  });

  it("spaces the first divider when undated tabs sit above it", async () => {
    await rail({
      tabs: [{ id: "a", label: "Agenda", meeting: null, isNote: false, week: null, date: null }, ...weeks],
    });
    expect(spaced()).toEqual([true, true, true]);
  });

  it("is a presentational row, not a link", async () => {
    await rail({ tabs: weeks });
    for (const d of dividers()) {
      expect(d.getAttribute("role")).toBe("presentation");
      expect(d.querySelector("a")).toBeNull();
    }
  });

  it("only shows at lg and up, where the rail is a column", async () => {
    await rail({ tabs: weeks });
    for (const d of dividers()) {
      expect(d.className).toMatch(/(^|\s)hidden(\s|$)/);
      expect(d.className).toContain("lg:flex");
    }
  });
});

describe("NotebookRail Move to notebook", () => {
  const openMenu = async (label: string) => {
    await click(byLabel(label)!);
    return [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim());
  };
  const picker = () => document.body.querySelector('[role="dialog"]');

  beforeEach(() => {
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(init.body as string) });
        return new Response(JSON.stringify({ ok: true }));
      }
      if (url.startsWith("/api/notebooks")) {
        return new Response(
          JSON.stringify({
            notebooks: [
              { id: "nb1", title: "Weekly sync", path: "Lab", workspaceType: "Lab", workspaceId: null, parentPageId: null, tabCount: 3, lastNoteAt: null, suggested: false },
              { id: "nb2", title: "Retro", path: "Lab", workspaceType: "Lab", workspaceId: null, parentPageId: null, tabCount: 1, lastNoteAt: null, suggested: false },
            ],
          }),
        );
      }
      return new Response(JSON.stringify({ templates: [], results: [] }));
    }) as never);
  });

  it("is offered to a manager, above Remove from notebook", async () => {
    await rail();
    const items = await openMenu("Options for Oct 6");
    expect(items).toEqual(["Rename…", "Detach from meeting", "Move to notebook…", "Remove from notebook", "Move to trash"]);
  });

  it("is not offered to someone who cannot manage", async () => {
    await rail({ canManage: false });
    expect(byLabel("Options for Oct 6")).toBeNull();
  });

  it("opens a picker across every space with the current notebook greyed out", async () => {
    await rail({ workspaceType: "Project", workspaceId: "p1" });
    await menuItem("Options for Oct 6", "Move to notebook");

    expect(picker()?.textContent).toContain("Move to notebook");
    const listing = vi.mocked(fetch).mock.calls.map((c) => String(c[0])).find((u) => u.startsWith("/api/notebooks"))!;
    const params = new URLSearchParams(listing.split("?")[1] ?? "");
    expect(params.get("workspaceType")).toBeNull();
    const rowFor = (title: string) => [...picker()!.querySelectorAll("button")].find((b) => b.textContent?.includes(title))!;
    expect(rowFor("Retro").disabled).toBe(false);
    expect(rowFor("Weekly sync").disabled).toBe(true);
    expect(rowFor("Weekly sync").textContent).toContain("Already here");
  });

  describe("into another audience", () => {
    const row = (over: Record<string, unknown>) => ({
      id: "nb9",
      title: "Core notes",
      path: "Core",
      workspaceType: "Core",
      workspaceId: null,
      parentPageId: null,
      tabCount: 1,
      lastNoteAt: null,
      suggested: false,
      who: "core",
      ...over,
    });
    const list = (rows: unknown[]) =>
      vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posts.push({ url, body: JSON.parse(init.body as string) });
          return new Response(JSON.stringify({ ok: true }));
        }
        return new Response(JSON.stringify({ notebooks: rows, templates: [] }));
      }) as never);
    const pick = async (title: string) => {
      await menuItem("Options for Oct 13", "Move to notebook");
      await click([...picker()!.querySelectorAll("button")].find((b) => b.textContent?.includes(title))!);
    };
    const confirmButton = (label: string) =>
      [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

    it("lists notebooks outside the note's space with who can open each", async () => {
      list([row({})]);
      await rail({ who: "lab" });
      await menuItem("Options for Oct 13", "Move to notebook");

      expect(picker()?.textContent).toContain("Core notes");
      expect(picker()?.textContent).toContain("Core can open it");
    });

    it("warns before a move to another space and names the new audience", async () => {
      list([row({})]);
      await rail({ who: "lab" });
      await pick("Core notes");

      expect(document.body.textContent).toContain("Who can open it changes");
      expect(document.body.textContent).toContain("Only Core will be able to open “Core notes”.");
      expect(posts).toEqual([]);
    });

    it("moves after the warning is accepted", async () => {
      list([row({})]);
      await rail({ who: "lab" });
      await pick("Core notes");
      await click(confirmButton("Move")!);

      expect(posts).toEqual([{ url: "/api/notebooks/nb9", body: { intent: "add-page", pageId: "p2" } }]);
    });

    it("leaves the note where it is when the warning is declined", async () => {
      list([row({})]);
      await rail({ who: "lab" });
      await pick("Core notes");
      await click(confirmButton("Cancel")!);

      expect(posts).toEqual([]);
    });

    it("does not warn for a notebook with the same audience", async () => {
      list([row({ id: "nb2", title: "Retro", workspaceType: "Lab", who: "lab" })]);
      await rail({ who: "lab" });
      await pick("Retro");

      expect(document.body.textContent).not.toContain("Who can open it changes");
      expect(posts).toEqual([{ url: "/api/notebooks/nb2", body: { intent: "add-page", pageId: "p2" } }]);
    });
  });

  it("moves the note into the pick and says where it went", async () => {
    await rail();
    await menuItem("Options for Oct 13", "Move to notebook");
    const retro = [...picker()!.querySelectorAll("button")].find((b) => b.textContent?.includes("Retro"))!;
    await click(retro);

    expect(posts).toEqual([{ url: "/api/notebooks/nb2", body: { intent: "add-page", pageId: "p2" } }]);
    expect(document.body.textContent).toContain("Moved to Retro");
    expect(picker()).toBeNull();
  });
});

describe("NotebookRail keep future notes here", () => {
  const offer = { meetingId: "m1", meetingTitle: "Weekly sync", notebookId: "nb2", notebookTitle: "Retro", occurrenceStart: "2026-10-13T15:00:00.000Z" };
  const pickRetro = async () => {
    await rail();
    await menuItem("Options for Oct 13", "Move to notebook");
    const dialog = document.body.querySelector('[role="dialog"]')!;
    await click([...dialog.querySelectorAll("button")].find((b) => b.textContent?.includes("Retro"))!);
  };
  const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

  beforeEach(() => {
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push({ url, body: JSON.parse(init.body as string) });
        return new Response(JSON.stringify(url === "/api/notebooks/nb2" ? { ok: true, seriesOffer: offer } : { ok: true }));
      }
      return new Response(
        JSON.stringify({
          notebooks: [
            { id: "nb2", title: "Retro", path: "Lab", workspaceType: "Lab", workspaceId: null, parentPageId: null, tabCount: 1, lastNoteAt: null, suggested: false },
          ],
          templates: [],
        }),
      );
    }) as never);
  });

  it("asks once the move answers with an offer", async () => {
    await pickRetro();

    const text = document.body.textContent!;
    expect(text).toContain("Moved Oct 13 to Retro.");
    expect(text).toContain("Keep future notes from Weekly sync here?");
    expect(button("Just this page")).toBeTruthy();
    expect(button("Keep here")).toBeTruthy();
  });

  it("Keep here points the series at the notebook for later meetings only", async () => {
    await pickRetro();
    await click(button("Keep here")!);

    expect(posts).toContainEqual({
      url: "/api/scheduled-meetings/m1/notebook",
      body: { notebookId: "nb2", scope: "future" },
    });
  });

  it("Just this page changes nothing", async () => {
    await pickRetro();
    await click(button("Just this page")!);

    expect(posts.map((p) => p.url)).toEqual(["/api/notebooks/nb2"]);
    expect(button("Keep here")).toBeUndefined();
  });

  it("asks nothing when the move answers with no offer", async () => {
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ ok: true }));
      return new Response(JSON.stringify({ notebooks: [{ id: "nb2", title: "Retro", path: "Lab", workspaceType: "Lab", workspaceId: null, parentPageId: null, tabCount: 1, lastNoteAt: null, suggested: false }], templates: [] }));
    }) as never);
    await pickRetro();

    expect(document.body.textContent).toContain("Moved to Retro");
    expect(document.body.textContent).not.toContain("Keep future notes");
  });
});

describe("NotebookRail Rename", () => {
  const promptInput = () => document.body.querySelector('[role="dialog"] input') as HTMLInputElement;
  const confirmButton = () =>
    [...document.body.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === "Rename")!;

  beforeEach(() => {
    vi.mocked(fetch).mockImplementation((async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") posts.push({ url, body: JSON.parse(init.body as string) });
      return new Response(JSON.stringify({ ok: true }));
    }) as never);
  });

  it("is offered on plain documents too, not just meeting notes", async () => {
    await rail();
    await click(byLabel("Options for Agenda")!);
    const items = [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim());
    expect(items[0]).toBe("Rename…");
  });

  it("prefills the current label and saves the trimmed title to that tab", async () => {
    await rail();
    await menuItem("Options for Oct 13", "Rename");
    expect(promptInput().value).toBe("Oct 13");

    await type(promptInput(), "  Kickoff  ");
    await click(confirmButton());

    expect(posts).toEqual([{ url: "/api/documents/p2", body: { title: "Kickoff" } }]);
  });

  it("sends nothing when the title is unchanged", async () => {
    await rail();
    await menuItem("Options for Oct 13", "Rename");
    await click(confirmButton());
    expect(posts).toEqual([]);
  });

  it("sends nothing when cancelled", async () => {
    await rail();
    await menuItem("Options for Oct 13", "Rename");
    await type(promptInput(), "Kickoff");
    await click([...document.body.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === "Cancel")!);
    expect(posts).toEqual([]);
  });

  it("will not save a blank title", async () => {
    await rail();
    await menuItem("Options for Oct 13", "Rename");
    await type(promptInput(), "   ");
    await click(confirmButton());
    expect(posts).toEqual([]);
    expect(document.body.textContent).toContain("Enter a title.");
  });
});

describe("NotebookRail blank note", () => {
  const addItems = async () => {
    await click([...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Add")!);
    return [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim());
  };

  it("is the first item of the Add menu, even for a notebook with no series", async () => {
    await rail();
    expect(await addItems()).toEqual(["Blank note", "Existing document…"]);
  });

  it("is listed before the next-meeting notes", async () => {
    await rail({
      nextNotes: [{ meetingId: "m1", meetingTitle: "Weekly sync", occurrenceStart: "2026-10-21T15:00:00.000Z" }],
    });
    expect((await addItems())[0]).toBe("Blank note");
  });

  it("is offered to an editor who cannot manage", async () => {
    await rail({ canManage: false });
    expect(await addItems()).toContain("Blank note");
  });

  it("is not offered to someone who cannot edit", async () => {
    await rail({ canEdit: false });
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Add")).toBe(false);
  });

  it("posts the new-note intent and opens the note it made", async () => {
    await rail();
    await menuItem("Add", "Blank note");

    expect(posts).toEqual([{ url: "/api/notebooks/nb1", body: { intent: "new-note" } }]);
    expect(container.textContent).toContain("opened");
  });
});

describe("NotebookRail next notes", () => {
  const noteItems = async () => {
    await click([...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Add")!);
    return [...document.body.querySelectorAll('[role="menuitem"]')].filter((el) => el.textContent?.includes("Note for"));
  };

  it("shows nothing for a notebook with no series to continue", async () => {
    await rail();
    expect(await noteItems()).toHaveLength(0);
  });

  it("keeps the single item for one target and posts its occurrence", async () => {
    await rail({ nextNotes: [{ meetingId: "m1", meetingTitle: "Weekly sync", occurrenceStart: "2026-10-21T15:00:00.000Z" }] });
    const items = await noteItems();
    expect(items.map((i) => i.textContent?.trim())).toEqual(["Note for the next meeting"]);

    await click(items[0]);
    expect(calendarPosts).toEqual([
      { intent: "add-meeting-note", meetingId: "m1", occurrence: "2026-10-21T15:00:00.000Z" },
    ]);
  });

  it("lists one labelled item per series, each posting its own meeting and occurrence", async () => {
    await rail({
      nextNotes: [
        { meetingId: "m1", meetingTitle: "Weekly sync", occurrenceStart: "2026-10-21T15:00:00.000Z" },
        { meetingId: "m2", meetingTitle: "Retro", occurrenceStart: "2026-10-23T15:00:00.000Z" },
      ],
    });

    const items = await noteItems();
    expect(items.map((i) => i.textContent?.trim())).toEqual([
      "Note for Weekly sync · Oct 21",
      "Note for Retro · Oct 23",
    ]);

    await click(items[1]);
    expect(calendarPosts).toEqual([
      { intent: "add-meeting-note", meetingId: "m2", occurrence: "2026-10-23T15:00:00.000Z" },
    ]);
  });
});

describe("NoteLocationLine", () => {
  const line = (over: Partial<Parameters<typeof NoteLocationLine>[0]> = {}) =>
    mount(() =>
      createElement(NoteLocationLine, {
        notebook,
        editViaMeeting: false,
        showControls: true,
        ...over,
      }),
    );
  const el = () => container.querySelector('[data-testid="note-location"]');

  it("carries no trail of its own: the shell's breadcrumb row names the note's place", async () => {
    await line();
    expect(el()!.querySelector("a")).toBeNull();
    expect(el()!.textContent).not.toContain("Weekly sync");
  });

  it("explains an edit that comes from the meeting", async () => {
    await line({ editViaMeeting: true });
    expect(byLabel("More information")).toBeTruthy();
  });

  it("says nothing extra for an edit that comes from base access", async () => {
    await line();
    expect(byLabel("More information")).toBeNull();
  });

  describe("a lone note", () => {
    const lone = { ...notebook, tabs: [notebook.tabs[0]!] };
    const items = async () => {
      await click(byLabel("Options for Oct 6")!);
      return [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim());
    };

    it("carries one menu for a manager, with the note and notebook actions in order", async () => {
      await line({ notebook: lone });
      expect(byLabel("Notebook options")).toBeNull();
      expect(await items()).toEqual([
        "Rename…",
        "Move to notebook…",
        "Detach from meeting",
        "Set template…",
        "Move to trash",
      ]);
    });

    it("offers the date, not Detach, on a note that is not a meeting note", async () => {
      const plain = { ...lone, tabs: [{ ...notebook.tabs[2]! }] };
      await line({ notebook: plain });
      await click(byLabel("Options for Agenda")!);
      const labels = [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.trim());
      expect(labels).toEqual(["Rename…", "Set date…", "Move to notebook…", "Set template…", "Move to trash"]);
    });

    it("opens the template dialog from the menu", async () => {
      await line({ notebook: lone });
      await menuItem("Options for Oct 6", "Set template…");
      expect(document.body.textContent).toContain("Notebook template");
    });

    it("keeps the Add menu beside it", async () => {
      await line({ notebook: lone });
      expect([...container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Add")).toBe(true);
    });

    it("trashes the note and leaves for the Drive, as the server trashes the empty notebook with it", async () => {
      await line({ notebook: lone });
      await menuItem("Options for Oct 6", "Move to trash");
      await click([...document.body.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (b) => b.textContent?.trim() === "Move to trash",
      )!);
      expect(posts).toEqual([{ url: "/api/notebooks/nb1", body: { intent: "trash-note", pageId: "nb1" } }]);
      expect(container.textContent).toContain("drive");
    });

    it("asks before detaching, then sends the detach", async () => {
      await line({ notebook: lone });
      await menuItem("Options for Oct 6", "Detach from meeting");
      expect(document.body.textContent).toContain("Detach “Oct 6” from the meeting?");
      await click([...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Detach")!);

      expect(posts).toHaveLength(1);
      expect(posts[0]!.url).toContain("nb1");
    });

    it("is not offered to someone who cannot manage", async () => {
      await line({ notebook: { ...lone, canManage: false } });
      expect(byLabel("Options for Oct 6")).toBeNull();
    });

    it("is not offered when the rail is showing", async () => {
      await line({ showControls: false, notebook: lone });
      expect(byLabel("Options for Oct 6")).toBeNull();
    });
  });

  it("carries the Add menu only when it stands in for the hidden rail", async () => {
    await line();
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Add")).toBe(true);
    act(() => root.unmount());
    container.remove();
    await line({ showControls: false });
    expect([...container.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Add")).toBe(false);
  });

  describe("meeting info", () => {
    const people = [
      { id: "u1", name: "Ada Lovelace" },
      { id: "u2", name: "Grace Hopper" },
    ];
    const withInfo = (meetingInfo: NotebookView["meetingInfo"]) => ({ notebook: { ...notebook, meetingInfo }, showControls: false });
    const rule = { meetingId: "m1", notebookTitle: "Weekly sync", setByName: "Ada Lovelace", setAt: "2026-09-20T12:00:00.000Z", canStop: true };

    it("shows the faces and a count for a notebook only the people invited can open", async () => {
      await line(withInfo({ restricted: { total: 4, people }, rule: null }));

      const restricted = container.querySelector('[data-testid="note-restricted"]')!;
      expect(restricted.textContent).toContain("Only these 4 people can open it.");
      expect(restricted.querySelectorAll("li").length).toBe(3);
      expect(restricted.querySelector('[title="Grace Hopper"]')).toBeTruthy();
    });

    it("says where the meeting's new pages go, and who set that", async () => {
      await line(withInfo({ restricted: null, rule }));

      expect(container.querySelector('[data-testid="note-series-rule"]')!.textContent).toContain(
        "New pages go to Weekly sync. Set by Ada Lovelace on Sep 20.",
      );
    });

    it("offers Stop only to someone who may clear it", async () => {
      await line(withInfo({ restricted: null, rule }));
      const stop = () => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Stop");
      expect(stop()).toBeTruthy();
      act(() => root.unmount());
      container.remove();
      await line(withInfo({ restricted: null, rule: { ...rule, canStop: false } }));
      expect(stop()).toBeUndefined();
    });

    it("Stop clears the series notebook after a confirm", async () => {
      await line(withInfo({ restricted: null, rule }));
      vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ok: true })));

      await click([...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Stop")!);
      await click([...document.body.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent?.trim() === "Unset")!);

      const call = vi.mocked(fetch).mock.calls.find((c) => String(c[0]).endsWith("/api/scheduled-meetings/m1/notebook"))!;
      expect(JSON.parse(call[1]!.body as string)).toEqual({ notebookId: null, scope: "future" });
    });

    it("draws the line even without controls or a meeting edit tip", async () => {
      await line(withInfo({ restricted: { total: 2, people }, rule: null }));
      expect(el()).not.toBeNull();
    });

    it("draws nothing for a notebook open to everyone with no series rule", async () => {
      await line(withInfo({ restricted: null, rule: null }));
      expect(el()).toBeNull();
    });
  });

  it("renders nothing when there is neither a tip nor a menu to show", async () => {
    await line({ showControls: false });
    expect(el()).toBeNull();
    act(() => root.unmount());
    container.remove();
    await line({ notebook: { ...notebook, canEdit: false } });
    expect(el()).toBeNull();
  });

  it("says no documents match once a search comes back empty", async () => {
    await rail();
    await menuItem("Add", "Existing document");
    const box = document.body.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    await act(async () => box.focus());
    await act(async () => box.click());
    expect(document.body.textContent).toContain("Type at least two letters to search");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ results: [] }))));
    await act(async () => typeInto(box, "zzz"));
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(document.body.textContent).toContain("No documents match");
  });
});

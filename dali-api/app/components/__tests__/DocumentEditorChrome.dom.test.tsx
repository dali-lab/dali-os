// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DOC_CARD_WIDTH } from "~/components/doc/page-card";

function MockDocEditor({ onEditorReady }: { onEditorReady?: (editor: unknown) => void }) {
  useEffect(() => onEditorReady?.({ document: [] }), []);
  return null;
}
vi.mock("~/components/doc", () => ({ DocEditor: MockDocEditor, appendBlocks: () => {}, stripBlockIds: () => {}, IMAGE_UPLOAD_ACCEPT: "image/*" }));
vi.mock("~/components/doc/comments", () => ({ DocCommentsPanel: () => null, useDocThreadCount: () => 0 }));
vi.mock("~/components/doc/find", () => ({ FindReplaceBar: () => createElement("div", { "data-testid": "find-bar" }) }));
vi.mock("~/components/drive/use-drive-destinations", () => ({
  useDriveDestinations: () => ({ rows: [] }),
}));
vi.mock("~/components/drive/use-move-page", () => ({ useMovePage: () => ({}) }));
vi.mock("~/components/drive/FolderPicker", () => ({ FolderPicker: () => null }));
vi.mock("~/components/sharing/ShareDialog", () => ({ ShareDialog: () => null }));
vi.mock("~/components/collab/VersionHistoryPanel", () => ({ VersionHistoryPanel: () => createElement("div", { "data-testid": "history" }) }));

const { FIND_SHORTCUT, VERSION_HISTORY_SHORTCUT } = await import("~/lib/shortcuts");
const { DocumentEditor } = await import("~/components/DocumentEditor");
const { PageBarSlotProvider, usePageBarTargetSetters } = await import("~/components/shell/page-bar-slot");
const { OverflowMenu } = await import("~/components/shell/OverflowMenu");
const { PageBarTrail } = await import("~/components/Breadcrumbs");
const { FeatureFlagsProvider } = await import("~/components/FeatureFlags");
const { ToastProvider } = await import("~/components/ui/toast");
const { DialogProvider } = await import("~/components/ui/dialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
    unobserve() {}
  },
);

let container: HTMLDivElement;
let root: Root;

function Header() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  return (
    <header>
      <PageBarTrail crumbs={[{ label: "Drive", to: "/drive" }, { label: "Notes", icon: <span data-testid="glyph">G</span> }]} />
      <div data-testid="status" ref={statusRef} />
      <div data-testid="actions" ref={actionsRef} />
      <OverflowMenu />
    </header>
  );
}

async function mount(chrome: "pageBar" | "panel" | "inline", extra: Record<string, unknown> = {}) {
  const editor = createElement(DocumentEditor, {
    pageId: "p1",
    initialTitle: "Notes",
    collabToken: null,
    userName: "Ada",
    currentUserId: "u1",
    canEdit: true,
    canComment: true,
    canManageAccess: true,
    workspaceType: "Member",
    tags: [],
    allTags: [],
    updatedAt: new Date().toISOString(),
    chrome,
    ...extra,
  } as never);
  const Stub = createRoutesStub([
    {
      path: "*",
      Component: () =>
        createElement(
          ToastProvider,
          null,
          createElement(DialogProvider, null, createElement(FeatureFlagsProvider, {
            flags: {},
            children: createElement(PageBarSlotProvider, { children: createElement("div", null, createElement(Header), editor as ReactNode) }),
          })),
        ),
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/documents/p1"] }));
  });
}

const actions = () => [...container.querySelectorAll<HTMLElement>("[data-testid=actions] button")].map((b) => b.getAttribute("aria-label") ?? b.textContent);
const openMenu = () =>
  act(async () => {
    container.querySelector<HTMLElement>("[aria-label='More actions']")!.click();
  });
const originalFetch = globalThis.fetch;
const subRows = () => [...document.body.querySelectorAll<HTMLElement>("[data-menu-sub] [role^='menuitem']")];
const subRow = (label: string) => subRows().find((el) => el.textContent === label)!;
async function submenu(label: string) {
  await openMenu();
  await act(async () => [...document.body.querySelectorAll<HTMLElement>("[aria-haspopup='menu'][role='menuitem']")].find((el) => el.textContent === label)!.click());
  return subRows().map((el) => el.textContent);
}
const items = () => [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe.each(["pageBar", "panel"] as const)("DocumentEditor in the %s", (chrome) => {
  it("keeps Share as a button and has no Download or own more button", async () => {
    await mount(chrome);
    if (chrome === "pageBar") {
      expect(actions()).toEqual(["Share"]);
      expect(container.querySelector("[data-testid=doc-action-row]")).toBeNull();
    } else {
      expect(actions()).toEqual(["Share"]);
    }
    expect(container.querySelector("[aria-label='Download']")).toBeNull();
    expect(container.querySelector("[aria-label='More options']")).toBeNull();
    expect(container.querySelectorAll("[aria-label='More actions']")).toHaveLength(1);
  });

  it("lists its rows in the shared order, with the find shortcut and the word count", async () => {
    await mount(chrome, { collabToken: "t", notebookConversion: { parentPageId: null } });
    await openMenu();
    expect(items().map((l) => l?.replace(/[⌘⌥⇧^].*$/, ""))).toEqual([
      "Duplicate",
      "Move to…",
      "Show in Drive",
      "Find and replace",
      "Page style",
      "Turn into",
      "Version history",
      "Import",
      "Download",
      "Delete document",
    ]);
    expect(items().find((l) => l?.startsWith("Find"))).toContain(FIND_SHORTCUT);
    expect(document.body.querySelector("[role='menu']")!.lastElementChild!.textContent).toMatch(/^0 words/);
  });

  it("offers every download in one submenu", async () => {
    await mount(chrome);
    expect(await submenu("Download")).toEqual(["PDF", "Word", "Markdown", "Print or save as PDF"]);
  });

  it("leaves out what a reader can't do", async () => {
    await mount(chrome, { canEdit: false, canManageAccess: false });
    await openMenu();
    expect(items().map((l) => l?.replace(FIND_SHORTCUT, ""))).toEqual(["Duplicate", "Show in Drive", "Find and replace", "Download"]);
  });
});

describe("DocumentEditor title actions", () => {
  const revealed = ["opacity-0", "group-hover/header:opacity-100", "group-focus-within/meta:opacity-100", "touch:opacity-100"];
  const holder = (label: string) =>
    [...container.querySelectorAll<HTMLElement>("[data-doc-meta] button")].find((b) => b.textContent?.trim() === label)!.closest(".opacity-0");

  it("shows Tag, Add icon and Add cover only on hover, focus or touch", async () => {
    await mount("pageBar", { isCore: true, workspaceType: "Lab" });
    for (const label of ["Tag", "Add icon", "Add cover"]) {
      for (const cls of revealed) expect(holder(label)!.classList).toContain(cls);
    }
  });

  it("keeps them while a picker is open or a cover uploads", async () => {
    await mount("pageBar", { isCore: true, workspaceType: "Lab" });
    const keep = "group-has-[[aria-expanded=true],[aria-busy=true]]/meta:opacity-100";
    expect(holder("Add icon")!.classList).toContain(keep);
    await act(async () => [...container.querySelectorAll<HTMLElement>("[data-doc-meta] button")].find((b) => b.textContent === "Add icon")!.click());
    expect(container.querySelector("[data-doc-meta] [aria-expanded=true]")).not.toBeNull();
  });

  it("shows no tag text to an editor who can't manage tags", async () => {
    await mount("pageBar", { isCore: false, workspaceType: "Lab" });
    const labels = [...container.querySelectorAll("[data-doc-meta] button")].map((b) => b.textContent?.trim());
    expect(labels).toEqual(["Add icon", "Add cover"]);
    expect(container.querySelector("[data-doc-meta]")!.textContent).not.toMatch(/tag/i);
  });

  it("leaves the row under the title empty for a reader of an untagged document", async () => {
    await mount("pageBar", { canEdit: false, isCore: false, workspaceType: "Lab" });
    const meta = container.querySelector("[data-doc-meta]")!;
    expect(meta.childNodes).toHaveLength(0);
    expect(meta.classList).toContain("empty:hidden");
  });

  it("leaves tags already on the document in view", async () => {
    await mount("pageBar", { isCore: true, workspaceType: "Lab", tags: [{ id: "t1", label: "Onboarding", slug: "onboarding", color: null }] });
    const chip = [...container.querySelectorAll<HTMLElement>("[data-doc-meta] span")].find((s) => s.textContent === "Onboarding")!;
    expect(chip.closest(".opacity-0")).toBeNull();
  });
});

describe("DocumentEditor menu settings", () => {
  const stubFetch = () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => new Response("{}", { status: /\/(typography|template)$/.test(url) ? 200 : 404 }));
    vi.stubGlobal("fetch", fetchMock);
    return (path: string) =>
      fetchMock.mock.calls.filter(([url]) => String(url).endsWith(path)).map(([, init]) => JSON.parse(init!.body as string));
  };
  afterEach(() => vi.stubGlobal("fetch", originalFetch));

  it("saves page style from the submenu, which stays open and checks the choice", async () => {
    const sent = stubFetch();
    await mount("pageBar");
    await submenu("Page style");
    expect(subRow("Default font").getAttribute("aria-checked")).toBe("true");
    await act(async () => subRow("Serif font").click());
    expect(subRow("Serif font").getAttribute("aria-checked")).toBe("true");
    await act(async () => subRow("Small text").click());
    expect(sent("/typography")).toEqual([
      expect.objectContaining({ font: "serif", smallText: false }),
      expect.objectContaining({ font: "serif", smallText: true }),
    ]);
  });

  it.each([
    ["the server's reason", async () => Response.json({ error: "Permission denied" }, { status: 403 }), "Permission denied"],
    ["a plain message offline", () => Promise.reject(new TypeError("offline")), "Couldn't change the page style. Try again."],
  ])("puts the page style back and gives %s when it can't be saved", async (_name, reply, message) => {
    vi.stubGlobal("fetch", (url: string) => (url.endsWith("/typography") ? reply() : Promise.resolve(new Response("{}", { status: 404 }))));
    await mount("pageBar");
    await submenu("Page style");
    await act(async () => subRow("Serif font").click());
    expect(document.body.textContent).toContain(message);
    expect(subRow("Default font").getAttribute("aria-checked")).toBe("true");
  });

  it.each([
    ["Member", "Private template"],
    ["Lab", "Template"],
  ])("turns a %s document into a template", async (workspaceType, label) => {
    const sent = stubFetch();
    await mount("pageBar", { workspaceType });
    expect(await submenu("Turn into")).toEqual([label]);
    await act(async () => subRow(label).click());
    expect(sent("/template")).toEqual([{ intent: "setTemplate", isTemplate: true }]);
  });

  it("unmarks a template from the menu itself", async () => {
    await mount("pageBar", { isTemplate: true });
    await openMenu();
    expect(items()).toContain("Unmark as template");
    expect(items()).not.toContain("Turn into");
  });

  it("picks the lab default for meeting notes in a submenu", async () => {
    const sent = stubFetch();
    await mount("pageBar", { isTemplate: true, meetingNoteTemplateAction: { scope: "lab", current: "Team" } });
    await submenu("Lab default for meeting notes");
    expect(subRow("Project notebooks").getAttribute("aria-checked")).toBe("true");
    await act(async () => subRow("No default").click());
    expect(sent("/template")).toHaveLength(1);
  });

  it("checks the project's meeting notes row while the template is in use", async () => {
    await mount("pageBar", { isTemplate: true, meetingNoteTemplateAction: { scope: "project", projectName: "Atlas", active: true } });
    await openMenu();
    const row = [...document.body.querySelectorAll("[role='menuitemcheckbox']")].find((el) => el.textContent === "Use for Atlas's meeting notes")!;
    expect(row.getAttribute("aria-checked")).toBe("true");
  });
});

describe("DocumentEditor page bar slots", () => {
  it("renders the status in the status slot, not the actions", async () => {
    await mount("pageBar", { updatedAt: new Date(Date.now() - 3600_000).toISOString() });
    expect(container.querySelector("[data-testid=status]")!.textContent).not.toBe("");
    expect(container.querySelector("[data-testid=actions]")!.textContent).not.toContain("Edited");
  });

  it("puts a belowTitle node inside the article, after the title and before the body", async () => {
    await mount("pageBar", { belowTitle: createElement("div", { "data-testid": "below-title" }) });
    const slot = container.querySelector("[data-testid=below-title]")!;
    const title = container.querySelector("[aria-label='Document title']")!;
    expect(title.closest("h1")).not.toBeNull();
    expect(title.tagName).not.toBe("H1");
    expect(slot).not.toBeNull();
    expect(title.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("drops the paper card for a flat meeting note and keeps it otherwise", async () => {
    await mount("pageBar", { flat: true });
    const flat = container.querySelector(".doc-canvas")!;
    expect(flat.className).not.toContain("border-border");
    expect(flat.className).not.toContain("bg-card");
    act(() => root.unmount());
    container.remove();
    await mount("pageBar");
    const card = container.querySelector(".doc-canvas")!;
    expect(card.className).toContain("border-border");
    expect(card.className).toContain("bg-card");
  });
});

describe("DocumentEditor title crumb", () => {
  it("renames from the crumb through the document save path", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
      url === "/api/documents/p1" ? new Response("{}") : originalFetch(url, init),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await mount("pageBar");
    await act(async () => container.querySelector<HTMLElement>("button[aria-label='Rename']")!.click());
    const input = container.querySelector<HTMLInputElement>("input[aria-label='Page name']")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Renamed");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    const call = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([url]) => url === "/api/documents/p1");
    expect(JSON.parse(call![1].body as string)).toEqual({ title: "Renamed" });
    globalThis.fetch = originalFetch;
  });

  it("keeps the crumb glyph static for an editor", async () => {
    await mount("pageBar");
    expect(container.querySelector("[data-testid=glyph]")!.closest("button")).toBeNull();
  });

  it("is a static crumb for a viewer who cannot edit", async () => {
    await mount("pageBar", { canEdit: false });
    expect(container.querySelector("button[aria-label='Rename']")).toBeNull();
  });
});

describe("DocumentEditor panel", () => {
  it("renders flat with no sticky toolbar of its own", async () => {
    await mount("panel");
    expect(container.querySelector(".doc-topbar")).toBeNull();
    expect(container.querySelector(".doc-canvas")!.className).not.toContain("bg-card");
    expect(container.querySelector(".sticky")).toBeNull();
  });
});

describe("DocumentEditor inline", () => {
  it("keeps its own toolbar, with one menu named after the document", async () => {
    await mount("inline");
    expect(container.querySelector(".doc-topbar")).not.toBeNull();
    await act(async () => container.querySelector<HTMLElement>("[aria-label='Actions for Notes']")!.click());
    expect(items()).toEqual(expect.arrayContaining(["Duplicate", "Find and replace", "Download"]));
  });
});

describe("DocumentEditor save status", () => {
  const status = () => container.querySelector("[data-testid=doc-sync-status]");

  it.each(["pageBar", "panel"] as const)("is icon-only in the %s with the words in a tooltip", async (chrome) => {
    await mount(chrome, { collabToken: "t" });
    const el = status();
    if (!el) return;
    expect(el.className).not.toContain("inline-grid");
    expect(el.querySelector("[class*='grid-area']")).toBeNull();
    expect(el.querySelector(":scope > span.sr-only")).not.toBeNull();
    await act(async () => {
      el.dispatchEvent(new FocusEvent("focus"));
      el.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(document.body.querySelector("[role='tooltip']")?.textContent).toMatch(/Saving…|Saved|Offline/);
  });

  it("keeps the stacked labels inline", async () => {
    await mount("inline", { collabToken: "t" });
    const el = status();
    if (!el) return;
    expect(el.className).toContain("inline-grid");
  });
});

describe.each(["pageBar", "panel"] as const)("Version history shortcut in the %s", (chrome) => {
  const press = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
    act(() => {
      document.body.dispatchEvent(event);
    });
    return event;
  };
  const combo = { key: "˙", code: "KeyH", metaKey: true, altKey: true, shiftKey: true };

  it("opens on the combo only", async () => {
    await mount(chrome, { collabToken: "t" });
    press({ ...combo, shiftKey: false });
    press({ ...combo, altKey: false });
    press({ ...combo, metaKey: false });
    expect(document.querySelector("[data-testid=history]")).toBeNull();
    expect(press(combo).defaultPrevented).toBe(true);
    expect(document.querySelector("[data-testid=history]")).not.toBeNull();
  });

  it("skips an event another handler already claimed", async () => {
    await mount(chrome, { collabToken: "t" });
    const claim = (e: Event) => e.preventDefault();
    window.addEventListener("keydown", claim, true);
    press(combo);
    window.removeEventListener("keydown", claim, true);
    expect(document.querySelector("[data-testid=history]")).toBeNull();
  });

  it("hints the shortcut on the menu item", async () => {
    await mount(chrome, { collabToken: "t" });
    await openMenu();
    expect(items().find((l) => l?.startsWith("Version history"))).toContain(VERSION_HISTORY_SHORTCUT);
  });
});

describe("the text column", () => {
  const card = () => container.querySelector(".doc-canvas")!;

  it("sets the width of the card around it", async () => {
    await mount("inline");
    expect(card().className).toContain(DOC_CARD_WIDTH);
  });

  it("leaves a side panel to its own width", async () => {
    await mount("panel");
    expect(card().className).not.toContain("max-w-");
  });

  it("has no limit on a full width page", async () => {
    await mount("inline", { typography: { font: "sans", smallText: false, fullWidth: true, nestingGuides: false } });
    expect(card().className).not.toContain("max-w-");
  });
});

describe("DocumentEditor title saving", () => {
  type Reply = () => Response | Promise<Response>;
  let sent: { title: string; keepalive?: boolean }[];
  const stub = (reply: Reply = () => new Response("{}")) => {
    sent = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      if (url !== "/api/documents/p1") return Promise.resolve(Response.json({ projects: [] }));
      sent.push({ title: JSON.parse(init!.body as string).title, keepalive: init!.keepalive });
      return Promise.resolve().then(reply);
    });
  };
  const title = () => container.querySelector<HTMLElement>("[aria-label='Document title']")!;
  const type = (text: string) =>
    act(async () => {
      title().focus();
      title().textContent = text;
      title().dispatchEvent(new Event("input", { bubbles: true }));
    });
  const leaveField = () => act(async () => title().blur());
  afterEach(() => {
    vi.useRealTimers();
    vi.stubGlobal("fetch", originalFetch);
  });

  it("saves at once when the field loses focus", async () => {
    stub();
    await mount("pageBar");
    await type("Plan");
    expect(sent).toEqual([]);
    await leaveField();
    expect(sent.map((s) => s.title)).toEqual(["Plan"]);
  });

  it("sends nothing when the field loses focus unchanged or empty", async () => {
    stub();
    await mount("pageBar");
    await type("Notes");
    await leaveField();
    await type(" ");
    await leaveField();
    expect(sent).toEqual([]);
  });

  it("saves once while typing goes on, without repeating it on blur", async () => {
    stub();
    await mount("pageBar");
    vi.useFakeTimers();
    await type("Plan");
    await act(async () => void (await vi.advanceTimersByTimeAsync(800)));
    await leaveField();
    expect(sent.map((s) => s.title)).toEqual(["Plan"]);
  });

  it("saves a title typed just before leaving the page", async () => {
    stub();
    await mount("pageBar");
    await type("Plan");
    await act(async () => root.unmount());
    expect(sent).toEqual([{ title: "Plan", keepalive: true }]);
    root = createRoot(container);
  });

  it("saves a title typed just before the tab closes", async () => {
    stub();
    await mount("pageBar");
    await type("Plan");
    await act(async () => void window.dispatchEvent(new Event("pagehide")));
    expect(sent).toEqual([{ title: "Plan", keepalive: true }]);
  });

  it.each([
    ["the server's reason", () => Response.json({ error: "Only the owner can rename this." }, { status: 403 }), "Only the owner can rename this."],
    ["a plain message offline", () => Promise.reject(new TypeError("offline")), "Couldn't rename. Try again."],
  ])("puts the old title back and gives %s when a rename fails", async (_name, reply, message) => {
    const post = vi.spyOn(window.parent, "postMessage");
    stub(reply as Reply);
    await mount("pageBar");
    await type("Plan");
    await leaveField();
    expect(title().textContent).toBe("Notes");
    expect(document.body.textContent).toContain(message);
    expect(post).not.toHaveBeenCalled();
    post.mockRestore();
  });

  it("leaves text typed after the failed rename alone", async () => {
    let refuse!: () => void;
    stub(() => new Promise((resolve) => (refuse = () => resolve(new Response("{}", { status: 500 })))));
    await mount("pageBar");
    await type("Plan");
    await leaveField();
    await type("Plan B");
    await act(async () => refuse());
    expect(title().textContent).toBe("Plan B");
  });

  it("does not leave the title on the Enter that accepts a composed word", async () => {
    await mount("pageBar");
    const press = (init: KeyboardEventInit) => {
      const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init });
      act(() => void title().dispatchEvent(e));
      return e.defaultPrevented;
    };
    expect(press({ isComposing: true })).toBe(false);
    expect(press({})).toBe(true);
  });

  it("puts a template mark back when it can't be saved", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 500 }));
    await mount("pageBar", { isTemplate: true });
    await openMenu();
    await act(async () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent === "Unmark as template")!.click());
    expect(document.body.textContent).toContain("Couldn't change the template setting. Try again.");
    await openMenu();
    expect(items()).toContain("Unmark as template");
  });
});

describe("DocumentEditor find bar", () => {
  it.each([
    ["pageBar", "var(--os-shell-header-h, 0px)"],
    ["panel", "0px"],
  ] as const)("docks under the header in the %s", async (chrome, barHeight) => {
    await mount(chrome, { collabToken: "t" });
    await openMenu();
    await act(async () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((el) => el.textContent?.startsWith("Find and replace"))!.click());
    expect(container.querySelector("[data-testid=find-bar]")!.parentElement!.className).toBe("dali-find-dock");
    expect(container.querySelector<HTMLElement>(".doc-surface")!.style.getPropertyValue("--doc-bar-h")).toBe(barHeight);
  });
});

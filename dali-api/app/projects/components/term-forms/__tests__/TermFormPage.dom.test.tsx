// @vitest-environment jsdom
import { appliedFilters, filterOptions, openFilter, pickFilter, removeFilter } from "~/components/__tests__/filter-bar-helpers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() });
const confirm = vi.fn();
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm }), useConfirmSubmit: () => () => () => undefined }));
vi.mock("../TermFormSettingsView", () => ({
  TermFormSettingsView: ({ slotLabel, gateAudience, onUndone }: { slotLabel: string; gateAudience: string | null; onUndone: () => void }) =>
    createElement("div", { "data-testid": "settings", onClick: onUndone }, `${slotLabel} settings ${gateAudience ?? "unlocked"}`),
}));
vi.mock("~/components/os-chrome", () => ({
  useOsChrome: () => ({ fieldLabel: "", pageTitle: "" }),
  modalCardClass: () => "",
}));
vi.mock("~/components/Modal", () => ({
  ModalCancel: ({ onCancel, children = "Cancel" }: { onCancel: () => void; children?: React.ReactNode }) =>
    createElement("button", { type: "button", onClick: onCancel }, children),
  Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? children : null),
  ModalHeader: ({ title, subtitle }: { title: string; subtitle?: string }) =>
    createElement("div", null, createElement("h2", null, title), subtitle && createElement("p", null, subtitle)),
}));
vi.mock("~/components/shell/page-bar-slot", () => ({
  usePageBarSlot: () => null,
  PageBarPortal: ({ children }: { children: React.ReactNode }) => createElement("div", { "data-testid": "page-bar" }, children),
  PageBarMenuItems: ({ items }: { items: ({ key: string; label: string; onSelect?: () => void } | false | null)[] }) =>
    items.map((i) => i && createElement("button", { key: i.key, type: "button", "data-menu-row": i.key, onClick: i.onSelect }, i.label)),
}));
vi.mock("~/projects/components/StaffingBoardPage", () => ({
  StaffingBoardPage: ({ label }: { label: string }) => createElement("div", { "data-testid": "board" }, `${label} board`),
}));
vi.mock("~/projects/components/AddResponseDialog", () => ({
  AddResponseDialog: () => createElement("div", null, "add-response-dialog"),
}));
vi.mock("../TermFormTermPicker", () => ({
  TermFormTermPicker: ({ selected }: { selected: { code: string } | null }) =>
    createElement("button", { type: "button" }, selected ? `picker ${selected.code}` : "picker none"),
}));

import { bindableForm } from "~/forms/lib/__tests__/bindable-form-fixture";
import { TermFormPage, type TermFormPageData } from "../TermFormPage";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

let root: Root;
let container: HTMLDivElement;

const counts = (over: Record<string, unknown> = {}) => ({
  responded: 58,
  expected: 61,
  missing: 3,
  missingUserIds: ["u2", "u3", "u4"],
  levelUp: null,
  ...over,
});
const binding = (over: Record<string, unknown> = {}) => ({
  bindingId: "b1",
  cycleId: "c1",
  formId: "f1",
  formName: "Winter intent form",
  published: false,
  publicToken: "tok",
  opensAt: null,
  closesAt: null,
  openedAt: "2026-11-01T12:00:00.000Z",
  closedAt: "2026-11-14T12:00:00.000Z",
  hasMapping: true,
  ...over,
});
const data = (over: Partial<TermFormPageData> & Record<string, unknown> = {}): TermFormPageData =>
  ({
    slot: "intent-to-work",
    row: {
      slot: "intent-to-work",
      label: "Intent to Work",
      term: { id: "t27w", code: "27W" },
      nextTermMissing: false,
      termStarted: false,
      state: "closed",
      stillOpen: false,
      collecting: true,
      binding: binding(),
      counts: counts(),
    },
    picker: { upcoming: null, collected: [] },
    canManage: true,
    board: { gate: "ok", cycle: { id: "c1" } },
    formMeta: { lastRemindedAt: null },
    missing: [
      { userId: "u2", name: "Dorothy Vaughan", email: "dorothy@example.edu" },
      { userId: "u3", name: "Alan Kay", email: null },
    ],
    reuse: null,
    forms: [],
    ...over,
  }) as unknown as TermFormPageData;

async function mount(d: TermFormPageData, url = "/core/term-forms/intent-to-work?term=t27w") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter([{ path: "/core/term-forms/:slot", loader: () => null, element: createElement(TermFormPage, { data: d }) }], {
    initialEntries: [url],
  });
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
  return container;
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const button = (label: string | RegExp) =>
  [...document.querySelectorAll("button")].find((b) => (typeof label === "string" ? b.textContent === label : label.test(b.textContent ?? ""))) as HTMLButtonElement | undefined;

const lastButton = (label: string) =>
  [...document.querySelectorAll("button")].filter((b) => b.textContent === label).at(-1) as HTMLButtonElement;

beforeEach(() => {
  confirm.mockResolvedValue(true);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("a closed intent to work form", () => {
  it("shows the term, a Closed chip, the dates and the Responded and Missing counts", async () => {
    const el = await mount(data());
    expect(el.textContent).toContain("picker 27W");
    expect(el.textContent).toContain("Closed");
    expect(el.textContent).toContain("Winter intent form · Opened Nov 1, closed Nov 14");
    expect(el.querySelectorAll("[data-slot='tabs'] a, [data-slot='settings'] a")).toHaveLength(3);
    expect(el.textContent).toMatch(/Responded\s*58/);
    expect(el.textContent).toMatch(/Missing\s*3/);
    expect(el.querySelector('[data-testid="board"]')?.textContent).toBe("Intent to work board");
  });

  it("offers Reopen and Add response to Core", async () => {
    await mount(data());
    expect(button("Reopen")).toBeTruthy();
    expect(button("Add response")).toBeTruthy();
    expect(button("Close")).toBeUndefined();
  });

  it("offers no actions to a member who can only view", async () => {
    await mount(data({ canManage: false }));
    expect(button("Reopen")).toBeUndefined();
    expect(button("Add response")).toBeUndefined();
  });

  it("puts its buttons in the tab row, not the page bar", async () => {
    const el = await mount(data());
    const inRow = [...el.querySelectorAll("[data-slot='controls'] button")].map((b) => b.textContent);
    expect(inRow).toEqual(["Reopen", "Add response"]);
    expect(el.querySelector("[data-testid='page-bar']")).toBeNull();
  });

  it("does not offer Reopen on a term a newer form replaced", async () => {
    const d = data();
    d.row.collecting = false;
    await mount(d);
    expect(button("Reopen")).toBeUndefined();
  });
});

describe("a term with no form yet", () => {
  const unopened = (over = {}) => {
    const d = data({ board: null, ...over });
    d.row.binding = null as never;
    d.row.state = "not-open" as never;
    return d;
  };

  it("opens it from the card that says it isn't open", async () => {
    const el = await mount(unopened());
    const card = [...el.querySelectorAll("section")].find((s) => s.textContent?.includes("isn't open for"))!;
    expect([...card.querySelectorAll("button")].map((b) => b.textContent)).toContain("Open for winter");
  });

  it("offers no way to open a form for a term it's too late for, even from an overview link", async () => {
    const d = unopened({
      forms: [{ id: "f2", name: "Other form", published: true }],
      reuse: { termCode: "26F", formName: "Fall form", questionCount: 3, editedAt: "2026-09-01T12:00:00.000Z" },
    });
    d.row.tooLate = true;
    const el = await mount(d, "/core/term-forms/intent-to-work?term=t27w&action=open");
    await flush();
    expect(el.textContent).toContain("Intent to work never opened for Winter 2027");
    expect(el.textContent).not.toContain("Paperwork");
    for (const label of [/^Open/, "Change form", "Pick a form"]) expect(button(label)).toBeUndefined();
  });

  it("has no Open button for a member who can only view", async () => {
    await mount(unopened({ canManage: false }));
    expect(button("Open for winter")).toBeUndefined();
  });
});

describe("Missing", () => {
  it("lists who is missing with Add response, and disables Remind while the form is closed", async () => {
    const el = await mount(data(), "/core/term-forms/intent-to-work?term=t27w&view=missing");
    expect(el.textContent).toContain("Dorothy Vaughan");
    expect(el.textContent).toContain("Alan Kay");
    expect(button("Remind 2 people")?.disabled).toBe(true);
    expect(el.textContent).toContain("This form isn't open");
    expect(el.querySelector('[data-testid="board"]')).toBeNull();
  });

  it("enables Remind while the form is open, and opens the composer with the default message", async () => {
    const d = data();
    d.row.state = "open";
    d.row.binding = binding({ published: true, closedAt: null, closesAt: "2026-11-21T12:00:00.000Z" }) as never;
    await mount(d, "/core/term-forms/intent-to-work?term=t27w&view=missing");
    const remind = button("Remind 2 people")!;
    expect(remind.disabled).toBe(false);
    await act(async () => remind.click());
    expect(document.body.textContent).toContain("Dorothy Vaughan and Alan Kay");
    const message = document.querySelector("textarea") as HTMLTextAreaElement;
    expect(message.value).toBe("You haven't filled out Winter intent form yet. It closes Nov 21.");
  });

  it("sends the reminder and says who it went to", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, sent: 2 }));
    vi.stubGlobal("fetch", fetchMock);
    const d = data();
    d.row.state = "open";
    d.row.binding = binding({ published: true, closedAt: null }) as never;
    await mount(d, "/core/term-forms/intent-to-work?term=t27w&view=missing");
    await act(async () => button("Remind 2 people")!.click());
    await act(async () => button("Send reminder")!.click());
    await flush();
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect(body.get("intent")).toBe("remind");
    expect(body.get("termId")).toBe("t27w");
    expect(toast.success).toHaveBeenCalledWith("Reminder sent to 2 people.");
  });
});

describe("level up", () => {
  it("has no Missing tab", async () => {
    const d = data({ slot: "level-up", missing: [] });
    d.row.slot = "level-up";
    d.row.state = "open";
    d.row.counts = counts({ responded: 12, expected: null, missing: null, missingUserIds: [], levelUp: { decided: 8, pending: 4, unmapped: 0 } }) as never;
    d.row.binding = binding({ published: true, closedAt: null }) as never;
    const el = await mount(d, "/core/term-forms/level-up?term=t27w");
    expect(el.textContent).not.toContain("Missing");
    expect(el.querySelector("[role='radio']")).toBeNull();
    expect(el.querySelector('[data-testid="board"]')?.textContent).toBe("Level up board");
  });

  it("ignores a view=missing link", async () => {
    const d = data({ slot: "level-up", missing: [] });
    d.row.slot = "level-up";
    const el = await mount(d, "/core/term-forms/level-up?term=t27w&view=missing");
    expect(el.querySelector('[data-testid="board"]')).not.toBeNull();
  });
});

describe("settings", () => {
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll("[data-slot='tabs'] a, [data-slot='settings'] a")].map((t) => t.getAttribute("aria-label") ?? t.textContent?.replace(/\d+$/, ""));
  const settingsTab = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-slot='settings'] a[aria-label='Settings']")!;
  const menuRow = (el: HTMLElement) => el.querySelector<HTMLElement>("[data-menu-row='settings']");

  it("is the tab at the end of the row, in place of the responses, with the lock", async () => {
    const el = await mount(data({ board: { gate: "ok", cycle: { id: "c1" }, binding: { gateAudience: "Group" } } as never }));
    expect(tabNames(el)).toEqual(["Responded", "Missing", "Settings"]);
    expect(el.querySelector('[data-testid="settings"]')).toBeNull();
    await act(async () => settingsTab(el).click());
    expect(el.querySelector('[data-testid="settings"]')?.textContent).toBe("Intent to work settings Group");
    expect(el.querySelector('[data-testid="board"]')).toBeNull();
    expect(settingsTab(el).getAttribute("aria-current")).toBe("page");
  });

  it("opens from the page menu and from a link", async () => {
    const el = await mount(data());
    await act(async () => menuRow(el)!.click());
    expect(el.querySelector('[data-testid="settings"]')).not.toBeNull();
    act(() => root.unmount());
    container.remove();
    const linked = await mount(data(), "/core/term-forms/intent-to-work?term=t27w&view=settings");
    expect(linked.querySelector('[data-testid="settings"]')).not.toBeNull();
  });

  it("goes back to the responses once an opening is undone", async () => {
    const el = await mount(data(), "/core/term-forms/intent-to-work?term=t27w&view=settings");
    await act(async () => el.querySelector<HTMLElement>('[data-testid="settings"]')!.click());
    expect(el.querySelector('[data-testid="board"]')).not.toBeNull();
  });

  it("can still add a response while settings are open", async () => {
    const el = await mount(data(), "/core/term-forms/intent-to-work?term=t27w&view=settings");
    await act(async () => [...el.querySelectorAll("button")].find((b) => b.textContent === "Add response")!.click());
    expect(el.textContent).toContain("add-response-dialog");
  });

  it("shows who the form locks the app for next to the status", async () => {
    const el = await mount(data({ board: { gate: "ok", cycle: { id: "c1" }, binding: { gateAudience: "Mentors" } } as never }));
    expect(el.textContent).toContain("Required for mentors");
  });

  it("shows no lock pill when the app isn't locked, and no settings to members who can't manage", async () => {
    const el = await mount(data({ canManage: false }), "/core/term-forms/intent-to-work?term=t27w&view=settings");
    expect(el.textContent).not.toContain("Required for");
    expect(menuRow(el)).toBeNull();
    expect(tabNames(el)).toEqual(["Responded", "Missing"]);
    expect(el.querySelector('[data-testid="settings"]')).toBeNull();
  });

  it("leaves out the Missing tab when nobody can be counted as missing", async () => {
    const d = data();
    d.row.counts = counts({ missing: null }) as typeof d.row.counts;
    const el = await mount(d);
    expect(tabNames(el)).toEqual(["Responded", "Settings"]);
  });
});

describe("project bids", () => {
  it("shows the bids board with its own Responded and Missing control", async () => {
    const d = data({ slot: "project-bids" });
    d.row.slot = "project-bids";
    const el = await mount(d, "/core/term-forms/project-bids?term=t27w");
    expect(el.querySelector('[data-testid="board"]')?.textContent).toBe("Project bids board");
    expect(el.querySelectorAll("[data-slot='tabs'] a, [data-slot='settings'] a")).toHaveLength(3);
  });

  const bidsData = (over: { hasIntent?: boolean; oddBidders?: unknown[]; otherBidForms?: unknown[] } = {}) => {
    const d = data({
      slot: "project-bids",
      missing: [
        { userId: "u1", name: "Ada Yes", email: "ada@dali.dev", intent: "yes" },
        { userId: "u2", name: "Lin Unsure", email: null, intent: "unsure" },
        { userId: "u3", name: "Ola Off", email: null, intent: "no" },
        { userId: "u4", name: "Kim Yes", email: null, intent: "yes" },
      ],
      bids: { hasIntent: true, oddBidders: [], otherBidForms: [], formOptions: [], ...over },
    } as never);
    d.row.slot = "project-bids";
    d.row.state = "open";
    d.row.binding = binding({ published: true, closedAt: null, otherBidFormIds: [] }) as never;
    return d;
  };
  it("starts the missing list on people who said yes, with a count per intent group", async () => {
    const el = await mount(bidsData(), "/core/term-forms/project-bids?term=t27w&view=missing");
    expect(el.textContent).toContain("Ada Yes");
    expect(el.textContent).toContain("Kim Yes");
    expect(el.textContent).not.toContain("Lin Unsure");
    expect(el.textContent).not.toContain("Ola Off");
    expect(button("Remind 2 people")).toBeDefined();
    expect(appliedFilters()).toEqual({ Intent: "Said yes" });
    expect(el.textContent).toContain("2 of 4 people");
    await openFilter("Intent");
    expect(filterOptions()).toEqual(["Said yes2", "Unsure1", "No intent response0"]);
  });

  it("shows each person's intent only when the filter is off", async () => {
    const el = await mount(bidsData(), "/core/term-forms/project-bids?term=t27w&view=missing");
    expect(el.textContent).not.toContain("Said no");
    await removeFilter("Intent");
    expect(el.textContent).toContain("Ola Off");
    expect(el.textContent).toContain("Said no");
    expect(button("Remind 4 people")).toBeDefined();
  });

  it("says when everyone in the group has bid", async () => {
    const d = bidsData();
    d.missing = d.missing.filter((m) => m.intent !== "yes");
    const el = await mount(d, "/core/term-forms/project-bids?term=t27w&view=missing");
    expect(el.textContent).toContain("Everyone who said yes has bid.");
  });

  it("reminds only the chosen group and tells the server which one", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, sent: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(bidsData(), "/core/term-forms/project-bids?term=t27w&view=missing");
    await pickFilter("Intent", "Unsure");
    await act(async () => button("Remind 1 person")!.click());
    expect(document.body.textContent).toContain("Lin Unsure");
    await act(async () => button("Send reminder")!.click());
    await flush();
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect(body.get("intentGroup")).toBe("unsure");
    expect(body.get("slot")).toBe("project-bids");
  });

  it("lists people who bid without saying yes under the list", async () => {
    const el = await mount(
      bidsData({
        oddBidders: [
          { userId: "k", name: "Ken T", email: null, intent: "no" },
          { userId: "d", name: "Dhruv M", email: null, intent: "none" },
        ],
      }),
      "/core/term-forms/project-bids?term=t27w&view=missing",
    );
    expect(el.textContent).toContain("2 people bid without saying yes: Ken T (said no), Dhruv M (no intent response)");
  });

  it("names the other bid forms it counts", async () => {
    const el = await mount(bidsData({ otherBidForms: [{ id: "engs", name: "ENGS 27W Project Bids" }] }));
    expect(el.textContent).toContain("Also counting ENGS 27W Project Bids");
  });

  it("without intent answers, lists everyone missing with no intent filter", async () => {
    const d = bidsData({ hasIntent: false });
    const el = await mount(d, "/core/term-forms/project-bids?term=t27w&view=missing");
    expect(el.textContent).toContain("Ola Off");
    expect(document.querySelector("[data-slot=filter-bar]")).toBeNull();
  });
});

describe("close", () => {
  const open = () => {
    const d = data();
    d.row.state = "open";
    d.row.binding = binding({ published: true, closedAt: null, closesAt: "2026-11-21T12:00:00.000Z" }) as never;
    return d;
  };

  it("confirms with how many haven't responded, then posts and says it closed", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    confirm.mockImplementation(async (opts: { onConfirm: () => Promise<string | void> }) => {
      await opts.onConfirm();
      return true;
    });
    await mount(open());
    await act(async () => button("Close")!.click());
    await flush();
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Close Intent to work?",
        description: "3 members haven't responded. They can't fill it out once it's closed. Core can still add a response or reopen it.",
        confirmLabel: "Close",
      }),
    );
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect([body.get("intent"), body.get("slot"), body.get("termId")]).toEqual(["close", "intent-to-work", "t27w"]);
    expect(toast.success).toHaveBeenCalledWith("Intent to work is closed.");
  });

  it("stays quiet when Core backs out", async () => {
    confirm.mockResolvedValue(false);
    await mount(open());
    await act(async () => button("Close")!.click());
    await flush();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("opens the close confirm from an overview link", async () => {
    await mount(open(), "/core/term-forms/intent-to-work?term=t27w&action=close");
    await flush();
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});

describe("reopen", () => {
  it("asks for a close date and the day-before reminder, then posts both", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, scheduled: false }));
    vi.stubGlobal("fetch", fetchMock);
    const d = data();
    d.row.binding = binding({ closesAt: "2026-11-21T20:00:00.000Z" }) as never;
    await mount(d);
    await act(async () => button("Reopen")!.click());
    expect(document.body.textContent).toContain("Reopen Intent to work");
    expect(document.body.textContent).toContain("Winter intent form · 3 members missing");
    expect(document.body.textContent).toContain("Remind missing members the day before");
    await act(async () => lastButton("Reopen").click());
    await flush();
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect(body.get("intent")).toBe("reopen");
    expect(body.get("remindBeforeClose")).toBe("1");
    expect(String(body.get("closesAt"))).toMatch(/^2026-11-2\d/);
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("Intent to work is open until"));
  });

  it("shows the server's refusal and keeps the dialog open", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "A newer term is collecting this form now." }, { status: 409 })));
    await mount(data());
    await act(async () => button("Reopen")!.click());
    await act(async () => lastButton("Reopen").click());
    await flush();
    expect(document.body.textContent).toContain("A newer term is collecting this form now.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("a term that isn't open", () => {
  const notOpen = (over: Record<string, unknown> = {}) => {
    const d = data({
      board: null,
      formMeta: null,
      missing: [],
      reuse: { termCode: "27W", formName: "Winter intent form", questionCount: 6, editedAt: "2026-10-28T12:00:00.000Z" },
      forms: [bindableForm({ id: "f9", name: "Spring intent form", published: false })],
      ...over,
    });
    d.row = { ...d.row, term: { id: "t27s", code: "27S" }, state: "not-open", collecting: false, binding: null, counts: null } as never;
    return d;
  };

  it("explains what opening does and which form it starts from", async () => {
    const el = await mount(notOpen(), "/core/term-forms/intent-to-work?term=t27s");
    expect(el.textContent).toContain("Intent to work isn't open for Spring 2027");
    expect(el.textContent).toContain("It reuses the winter form");
    expect(el.textContent).toContain("Winter intent form");
    expect(el.textContent).toContain("6 questions");
    expect(button("Open for spring")).toBeTruthy();
    expect(el.querySelector("[role='radio']")).toBeNull();
    expect(el.querySelector('[data-testid="board"]')).toBeNull();
  });

  it("opens through a dialog with an open date, a close date and the reminder", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, scheduled: false }));
    vi.stubGlobal("fetch", fetchMock);
    await mount(notOpen());
    await act(async () => button("Open for spring")!.click());
    expect(document.body.textContent).toContain("Open Intent to work for spring");
    expect(document.body.textContent).toContain("Open on");
    expect(document.body.textContent).toContain("Close date");
    expect(document.body.textContent).toContain("Leave empty to keep it open until Core closes it.");
    await act(async () => button("Open")!.click());
    await flush();
    const body = fetchMock.mock.calls[0][1].body as FormData;
    expect([body.get("intent"), body.get("slot"), body.get("termId")]).toEqual(["open", "intent-to-work", "t27s"]);
    expect(body.get("closesAt")).toBe("");
    expect(body.get("remindBeforeClose")).toBe("0");
    expect(toast.success).toHaveBeenCalledWith("Intent to work is open.");
  });

  it("warns that opening the next term stops a form that is still collecting", async () => {
    const d = notOpen();
    d.picker = { upcoming: { id: "t27s", code: "27S" }, collected: [{ term: { id: "t27w", code: "27W" }, state: "open", counts: { responded: 1, expected: 2, levelUp: null } }] };
    await mount(d);
    await act(async () => button("Open for spring")!.click());
    expect(document.body.textContent).toContain("Opening it for spring stops winter's form collecting.");
  });

  it("opens the dialog from an overview link", async () => {
    await mount(notOpen(), "/core/term-forms/intent-to-work?term=t27s&action=open");
    await flush();
    expect(document.body.textContent).toContain("Open Intent to work for spring");
  });

  it("says so when the next term isn't set up", async () => {
    const d = notOpen();
    d.row = { ...d.row, term: null, nextTermMissing: true } as never;
    const el = await mount(d);
    expect(el.textContent).toContain("Next term isn't set up yet");
    expect(button(/^Open for/)).toBeUndefined();
  });
});

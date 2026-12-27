// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub, useLocation } from "react-router";

const history = vi.hoisted(() => ({ undo: vi.fn(), redo: vi.fn() }));

// The rich-text editor and the collab room need a real browser + server.
vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("~/components/collab/useSharedCollection", async () => {
  const { useState } = await import("react");
  return {
    useSharedArray: (_room: string, _token: string | null, _key: string, initial: unknown[]) => {
      const [items, setItems] = useState(initial);
      return {
        items,
        setItems,
        push: (item: unknown) => setItems((p) => [...p, item]),
        remove: (i: number) => setItems((p) => p.filter((_, j) => j !== i)),
        move: () => {},
        undo: history.undo,
        redo: history.redo,
        canUndo: true,
        canRedo: true,
        synced: true,
      };
    },
  };
});
const phone = vi.hoisted(() => ({ on: false }));
vi.mock("~/hooks/useIsMobile", async (original) => ({ ...(await original<object>()), useIsMobile: () => phone.on, useMediaQuery: () => phone.on }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => "America/New_York" }));

import { FormDetail } from "../FormDetail";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { pageCommands } from "~/components/shell/page-menu";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";
import { OverflowMenu } from "~/components/shell/OverflowMenu";
import { PageBarTrail } from "~/components/Breadcrumbs";

let commands: ReturnType<typeof pageCommands> = [];
function CommandsProbe() {
  commands = pageCommands(usePageMenu().items);
  return null;
}

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const question = {
  key: "q1",
  type: "text",
  required: true,
  data: { label: "Name" },
};

function loaderData(overrides: Record<string, unknown> = {}) {
  return {
    form: {
      id: "f1",
      name: "My form",
      createdAt: new Date().toISOString(),
      published: false,
      publicToken: null,
      oneResponsePerMember: false,
      notifyOnSubmission: false,
      listed: false,
      opensAt: null,
      closesAt: null,
      folderPageId: null,
      rankedChoiceBlocks: [],
      draft: null,
      versions: [
        {
          id: "v1",
          versionNumber: 1,
          questions: [question],
          description: null,
          createdAt: new Date().toISOString(),
          createdByName: "Ada",
          submissionCount: 0,
          locked: false,
        },
      ],
    },
    terms: [],
    usages: [],
    managing: null,
    hiringLinks: [],
    driveCrumbs: null,
    page: { workspaceType: "Lab" },
    collabToken: null,
    results: null,
    ...overrides,
  };
}

let container: HTMLDivElement;
let root: Root;

const submitted: Array<Record<string, string>> = [];
let actionResult: Record<string, unknown> = { ok: true };

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  return createElement(
    "header",
    null,
    createElement(PageBarTrail, { crumbs: [{ label: "Forms", to: "/forms" }, { label: "My form", icon: createElement("span", { "data-testid": "glyph" }, "G") }] }),
    createElement("div", { "data-testid": "status", ref: statusRef }),
    createElement("div", { "data-testid": "actions", ref: actionsRef }),
    createElement(OverflowMenu, { shellItems: [{ group: "link", key: "copy", label: "Copy link", onSelect: () => {} }] }),
  );
}

function SearchProbe() {
  return createElement("output", { "data-testid": "search" }, useLocation().search);
}

async function mount(data: ReturnType<typeof loaderData>, url = "/forms/edit/f1") {
  const Stub = createRoutesStub([
    {
      path: "/forms/edit/:formId",
      Component: () =>
        createElement(
          ToastProvider,
          null,
          createElement(
            DialogProvider,
            null,
            createElement(PageBarSlotProvider, { children: createElement("div", null, createElement(Bar), createElement(FormDetail), createElement(SearchProbe), createElement(CommandsProbe)) }),
          ),
        ),
      loader: () => data,
      action: async ({ request }) => {
        submitted.push(Object.fromEntries(await request.formData()) as Record<string, string>);
        return { ...actionResult };
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: [url] }));
  });
  // Let the stub's loader resolve and the route render.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

afterEach(() => {
  submitted.length = 0;
  actionResult = { ok: true };
  act(() => root.unmount());
  container.remove();
});

describe("FormDetail", () => {
  it("renders a version view", async () => {
    await mount(loaderData());
    expect(container.textContent).toContain("Questions");
    expect(container.textContent).toContain("Name");
  });

  it("undoes and redoes the builder's edits from the keyboard", async () => {
    const data = loaderData({ collabToken: "token" });
    data.form.draft = { questions: [question], description: null } as never;
    await mount(data);
    history.undo.mockClear();
    history.redo.mockClear();
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true })));
    expect(history.undo).toHaveBeenCalledTimes(1);
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, shiftKey: true, bubbles: true })));
    expect(history.redo).toHaveBeenCalledTimes(1);
  });

  it("renders the builder for a form with a draft", async () => {
    const data = loaderData();
    data.form.draft = { questions: [question], description: null } as never;
    await mount(data);
    expect(container.textContent).toContain("Short answer");
  });

  // Regression: a question saved without a key crashed the builder on render
  // ("Cannot read properties of null (reading 'after')").
  it("renders the builder when a question has no key", async () => {
    const data = loaderData();
    const { key: _key, ...keyless } = question;
    data.form.draft = { questions: [keyless], description: null } as never;
    await mount(data);
    expect(container.textContent).toContain("Name");
    expect(container.textContent).not.toContain("Unexpected Application Error");
  });

  // Regression: an earlier collab bug stored empty `{}` questions in drafts,
  // which crashed the builder ("reading 'label'").
  it("renders the builder when the draft holds an empty question", async () => {
    const data = loaderData();
    data.form.draft = { questions: [{}, question], description: null } as never;
    await mount(data);
    expect(container.textContent).toContain("Name");
    expect(container.textContent).not.toContain("Unexpected Application Error");
  });

  it("renders the builder for a brand-new form", async () => {
    const data = loaderData();
    data.form.versions = [];
    await mount(data);
    expect(container.textContent).toContain("No questions yet");
  });

  describe("results view", () => {
    const url = "/forms/edit/f1?tab=summary&version=1";
    const responsesUrl = "/forms/edit/f1?tab=responses&version=1";
    const table = {
      versionId: "v1",
      isPartnerApplicationForm: false,
      totalCount: 1,
      matchCount: 1,
      page: 1,
      hasNext: false,
      columns: [{ key: "q1", label: "Name" }],
      hiddenColumns: [],
      slotOptions: [],
      filterQuestions: [],
      responses: [
        {
          id: "s1",
          createdAt: "2026-05-20T10:00:00.000Z",
          edited: false,
          deleteBlocked: null,
          deleteEffects: [],
          name: "Ada",
          email: null,
          slot: null,
          submitterIp: null,
          partnerApplication: null,
          rows: [{ key: "q1", label: "Name", value: "Ada" }],
        },
      ],
    };
    const summary = {
      versionId: "v1",
      slotOptions: [],
      filterQuestions: [],
      summary: {
        total: 4,
        questions: [{ kind: "text", key: "q1", number: 1, label: "Name", answered: 3, skipped: 1 }],
      },
    };
    const buttons = () => [...container.querySelectorAll("button")].map((b) => b.textContent);

    it("shows the summary under the tabs", async () => {
      await mount(loaderData({ results: null, summary } as never), url);
      expect(container.querySelector("table")).toBeNull();
      const radios = [...container.querySelectorAll("nav[aria-label='Form view'] a")];
      expect(radios.map((r) => r.textContent?.replace(/\d+$/, ""))).toEqual(["Questions", "Summary", "Responses"]);
      expect(radios.filter((r) => r.getAttribute("aria-current") === "page").map((r) => r.textContent)).toEqual(["Summary"]);
      expect(container.textContent).toContain("3 answered, 1 skipped");
    });

    it("shows the table under the toggle on the Responses view", async () => {
      await mount(loaderData({ results: table, summary: null } as never), responsesUrl);
      expect(container.querySelector("table")).not.toBeNull();
      const checked = container.querySelector("nav[aria-label='Form view'] [aria-current=page]");
      expect(checked?.textContent).toMatch(/^Responses/);
    });

    const pick = async (label: string) => {
      const radio = [...container.querySelectorAll("nav[aria-label='Form view'] a")].find((el) =>
        el.textContent?.startsWith(label),
      );
      await act(async () => void radio!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    };
    const search = () => new URLSearchParams(container.querySelector("[data-testid=search]")!.textContent!);

    it("gives Responses its own address, keeping the version", async () => {
      await mount(loaderData({ results: null, summary } as never), url);
      await pick("Responses");
      expect(search().get("tab")).toBe("responses");
      expect(search().get("version")).toBe("1");
    });

    it("switches Responses to Summary dropping the page", async () => {
      await mount(loaderData({ results: table, summary: null } as never), `${responsesUrl}&page=3&q=ada`);
      await pick("Summary");
      expect(search().get("tab")).toBe("summary");
      expect(search().get("page")).toBeNull();
      expect(search().get("version")).toBe("1");
      expect(search().get("q")).toBe("ada");
    });

    it("drops every results param when switching to Questions", async () => {
      await mount(loaderData({ results: table, summary: null } as never), `${responsesUrl}&a=q1:is:x`);
      await pick("Questions");
      expect(container.querySelector("[data-testid=search]")!.textContent).toBe("");
    });

    it("shows the search box on Responses only", async () => {
      await mount(loaderData({ results: table, summary: null } as never), responsesUrl);
      expect(container.querySelector("input[type=search], input[placeholder^='Search by name']")).not.toBeNull();
    });
  });

  describe("draft autosave", () => {
    const text = () => container.textContent ?? "";
    const button = (label: string) =>
      [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label);
    const click = async (el: Element | undefined) => {
      expect(el).toBeTruthy();
      await act(async () => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    };
    const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
    const until = async (check: () => boolean) => {
      for (let i = 0; i < 40 && !check(); i++) await wait(50);
    };
    const addQuestion = async () => {
      await click(button("Add question"));
      const item = [...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.includes("Short answer"));
      await click(item);
    };
    const openOverflow = async () => {
      await click(document.body.querySelector("[aria-label='More actions']") ?? undefined);
    };
    const menuItem = (label: string) =>
      [...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === label);
    const withDraft = () => {
      const data = loaderData();
      data.form.draft = { questions: [question], description: null } as never;
      return data;
    };

    it("has no Save button in draft mode and offers Discard changes", async () => {
      await mount(withDraft());
      expect(button("Save")).toBeUndefined();
      expect(button("Cancel")).toBeUndefined();
      expect(button("Discard changes")).toBeUndefined();
      await openOverflow();
      expect(menuItem("Discard changes")).toBeTruthy();
    });

    it("hides Discard changes when no draft exists yet", async () => {
      const data = loaderData();
      data.form.versions = [];
      await mount(data);
      await openOverflow();
      expect(menuItem("Discard changes")).toBeUndefined();
    });

    it("saves the draft once after edits stop and shows Saved", async () => {
      await mount(withDraft());
      await addQuestion();
      expect(submitted).toHaveLength(0);
      await wait(1200);
      expect(submitted.filter((s) => s.intent === "save-draft")).toHaveLength(1);
      expect(JSON.parse(submitted[0].questions)).toHaveLength(2);
      await until(() => text().includes("Saved"));
      expect(text()).toContain("Saved");
    });

    it("does not save when nothing changed", async () => {
      await mount(withDraft());
      await wait(1200);
      expect(submitted).toHaveLength(0);
    });

    it("says it didn't save and resends on Try again", async () => {
      actionResult = { error: "Nope" };
      await mount(withDraft());
      await addQuestion();
      await wait(1200);
      await until(() => text().includes("Not saved."));
      actionResult = { ok: true };
      await click(button("Try again"));
      await until(() => text().includes("Saved"));
      expect(submitted.filter((s) => s.intent === "save-draft")).toHaveLength(2);
      expect(text()).toContain("Saved");
    });

    it("confirms before discarding a draft, then submits discard-draft", async () => {
      await mount(withDraft());
      await openOverflow();
      await click(menuItem("Discard changes"));
      expect(submitted).toHaveLength(0);
      const confirm = [...document.body.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find(
        (b) => b.textContent?.trim() === "Discard",
      );
      await click(confirm);
      await wait(50);
      expect(submitted).toEqual([{ intent: "discard-draft", id: "f1" }]);
      await until(() => text().includes("Responses"));
      expect(text()).toContain("Responses");
    });

    it("does not discard when the confirm is cancelled", async () => {
      await mount(withDraft());
      await openOverflow();
      await click(menuItem("Discard changes"));
      const cancel = [...document.body.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find(
        (b) => b.textContent?.trim() === "Cancel",
      );
      await click(cancel);
      await wait(50);
      expect(submitted).toHaveLength(0);
    });

    it("routes an edit of a published version into the draft", async () => {
      await mount(loaderData());
      await click([...document.body.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Version 1")));
      await click(button("Edit version 1"));
      await openOverflow();
      expect(menuItem("Discard changes")).toBeUndefined();
      expect(text()).toContain("Draft of version 2");
      await addQuestion();
      await wait(1200);
      expect(submitted.map((s) => s.intent)).toEqual(["save-draft"]);
    });

    it("flushes a pending autosave before publishing", async () => {
      await mount(withDraft());
      await addQuestion();
      await click(button("Publish"));
      await wait(100);
      expect(submitted.map((s) => s.intent)).toEqual(["save-draft", "save-version"]);
      expect(submitted[1].publish).toBe("true");
    });
  });

  describe("page bar", () => {
    const click = async (el: Element | null | undefined) => {
      expect(el).toBeTruthy();
      await act(async () => {
        el!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    };
    const actions = () => container.querySelector("[data-testid=actions]")!;
    // Icon-only buttons (Share) are named by their aria-label.
    const actionLabels = () =>
      [...actions().querySelectorAll("button")].map((b) => b.textContent?.trim() || b.getAttribute("aria-label"));
    const publishButton = () => [...actions().querySelectorAll("button")].find((b) => /^Publish/.test(b.textContent ?? ""));
    const withDraft = (data = published()) => {
      data.form.draft = { questions: [question, { ...question, key: "q2" }], description: null } as never;
      return data;
    };
    const status = () => container.querySelector("[data-testid=status]")!.textContent;
    const overflow = async () => {
      await click(container.querySelector("[aria-label='More actions']"));
      return [...document.body.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim());
    };
    const published = () => {
      const data = loaderData();
      Object.assign(data.form, { published: true, publicToken: "tok" });
      return data;
    };

    it("has no title row in the page", async () => {
      await mount(loaderData());
      expect(container.querySelector("input[aria-label='Form name']")).toBeNull();
    });

    it("says Live, and which version is open and who published it", async () => {
      await mount(published());
      expect(status()).toBe("Live");
      expect(container.textContent).toMatch(/Version 1, published by Ada on [A-Z][a-z]{2} \d{1,2}/);
    });

    it("says Draft before a form is published", async () => {
      await mount(loaderData());
      expect(status()).toBe("Draft");
      expect(container.textContent).toContain("Version 1, saved by Ada on");
    });

    it("live with nothing changed: Publish changes is off and says why", async () => {
      await mount(published());
      expect(actionLabels()).toEqual(["Share", "Preview", "Publish changes"]);
      expect(publishButton()!.getAttribute("aria-disabled")).toBe("true");
      expect(status()).not.toContain("Changes not published");
    });

    it("live with a draft: says changes are not published and offers to publish them", async () => {
      await mount(withDraft());
      expect(status()).toContain("LiveChanges not published");
      expect(publishButton()!.textContent).toBe("Publish changes");
      expect(publishButton()!.getAttribute("aria-disabled")).toBeNull();
    });

    it("never published: Publish makes the saved version live", async () => {
      await mount(loaderData());
      await click(publishButton());
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
      expect(submitted).toEqual([{ intent: "publish-form", id: "f1" }]);
    });

    it("can't publish a form without questions", async () => {
      const data = loaderData();
      data.form.versions = [];
      await mount(data);
      expect(publishButton()!.getAttribute("aria-disabled")).toBe("true");
    });

    it("asks before unpublishing, even when nothing else uses the form", async () => {
      await mount(published());
      await overflow();
      await click([...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === "Unpublish"));
      expect(submitted).toHaveLength(0);
      const dialog = document.body.querySelector('[role="dialog"], [role="alertdialog"]')!;
      expect(dialog.textContent).toContain("Its link stops working until you publish it again.");
      await click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Unpublish"));
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
      expect(submitted).toEqual([{ intent: "unpublish-form", id: "f1" }]);
    });

    it("opens a question of the live version for editing in a draft", async () => {
      await mount(published());
      await click([...container.querySelectorAll("h4 button")].find((b) => b.textContent === "Name"));
      expect(container.textContent).toContain("Draft of version 2");
      expect([...container.querySelectorAll<HTMLInputElement>("input")].some((i) => i.value === "Name")).toBe(true);
    });

    it("removes a question of the live version in a draft, never from the version", async () => {
      await mount(published());
      await click(container.querySelector("[aria-label='Actions for Name']"));
      await click([...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === "Remove"));
      expect(container.textContent).toContain("Draft of version 2");
      expect(container.textContent).toContain("No questions yet");
    });

    it("copies the fill link from the menu when published", async () => {
      const writeText = vi.fn(async () => {});
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
      await mount(published());
      await overflow();
      await click([...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === "Copy form link"));
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/forms/fill/tok`);
    });

    it("has the same menu as the other editors, in the same order", async () => {
      await mount(published());
      expect(await overflow()).toEqual([
        "View live",
        "Copy link",
        "Move to…",
        "Show in Drive",
        "Copy form link",
        "QR code",
        "Version history",
        "Settings",
        "Unpublish",
        "Delete form",
      ]);
    });

    it("offers no QR code or Unpublish before publishing", async () => {
      await mount(loaderData());
      expect(await overflow()).toEqual(["Copy link", "Move to…", "Show in Drive", "Version history", "Settings", "Delete form"]);
    });

    it("opens settings on the page, in place of the questions", async () => {
      await mount(loaderData());
      await click(container.querySelector("a[aria-label='Settings']"));
      expect(container.querySelector("[data-testid=search]")!.textContent).toBe("?tab=settings");
      const settings = container.querySelector<HTMLElement>("section[aria-label='Form settings']")!;
      expect(settings.textContent).toContain("One response per member");
      expect(container.querySelector("h4")!.closest("[hidden]")).not.toBeNull();
      await click([...container.querySelectorAll("nav[aria-label='Form view'] a")][0]);
      expect(container.querySelector("section[aria-label='Form settings']")).toBeNull();
      expect(container.querySelector("h4")!.closest("[hidden]")).toBeNull();
    });

    it("opens settings from ⌘K in the current tab, not as a link", async () => {
      await mount(loaderData());
      const settings = commands.find((c) => c.key === "settings")!;
      expect(settings).not.toHaveProperty("to");
      await act(async () => (settings as { onSelect: () => void }).onSelect());
      expect(container.querySelector("[data-testid=search]")!.textContent).toBe("?tab=settings");
      expect(container.querySelector("section[aria-label='Form settings']")).not.toBeNull();
    });

    it("keeps the draft editor and its edits while settings are open", async () => {
      const data = loaderData();
      data.form.draft = { questions: [question], description: null } as never;
      await mount(data);
      await click([...container.querySelectorAll("h4 button")].find((b) => b.textContent === "Name"));
      const editor = () => [...container.querySelectorAll<HTMLInputElement>("input")].find((i) => i.value.startsWith("Name"))!;
      const before = editor();
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(before, "Name you go by");
        before.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await click(container.querySelector("a[aria-label='Settings']"));
      expect(editor().closest("[hidden]")).not.toBeNull();
      await click([...container.querySelectorAll("nav[aria-label='Form view'] a")][0]);
      expect(editor()).toBe(before);
      expect(editor().value).toBe("Name you go by");
      expect(editor().closest("[hidden]")).toBeNull();
    });

    it("adds Discard changes to the overflow when a draft exists", async () => {
      const data = loaderData();
      data.form.draft = { questions: [question], description: null } as never;
      await mount(data);
      expect(await overflow()).toContain("Discard changes");
    });

    it("renames from the title crumb with the existing rename action", async () => {
      await mount(loaderData());
      await click(container.querySelector("button[aria-label='Rename']"));
      const input = container.querySelector<HTMLInputElement>("input[aria-label='Page name']")!;
      expect(input.value).toBe("My form");
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Renamed form");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
      expect(submitted).toContainEqual({ intent: "rename-form", id: "f1", name: "Renamed form" });
    });

    it("keeps the crumb glyph static, with no icon picker in the bar", async () => {
      await mount(loaderData());
      expect(container.querySelector("[data-testid=glyph]")!.closest("button")).toBeNull();
    });

    it("renames from the page title with the existing rename action", async () => {
      await mount(loaderData());
      const input = container.querySelector<HTMLInputElement>("input[aria-label='Title']")!;
      expect(input.value).toBe("My form");
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Renamed form");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => void input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
      expect(submitted).toContainEqual({ intent: "rename-form", id: "f1", name: "Renamed form" });
    });

    it("sets the form icon from the page title with set-form-icon", async () => {
      await mount(loaderData());
      await click([...container.querySelectorAll("button")].find((b) => b.textContent === "Add icon"));
      await click([...document.body.querySelectorAll("button")].find((b) => b.textContent === "🚀"));
      await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
      expect(submitted).toContainEqual({ intent: "set-form-icon", id: "f1", iconEmoji: "🚀" });
    });

    it("has no Rename row in the overflow", async () => {
      await mount(loaderData());
      expect(await overflow()).not.toContain("Rename");
    });

    it("moves Preview into the menu on a phone and keeps the feature's link in the page", async () => {
      phone.on = true;
      try {
        await mount(loaderData({ managing: { label: "Fall hiring", href: "/hiring/cycles/1" } }));
        expect(actionLabels()).toEqual(["Publish changes"]);
        expect(await overflow()).toContain("Preview");
        expect(container.querySelector("a[href='/hiring/cycles/1']")!.textContent).toBe("Managed by Fall hiring");
      } finally {
        phone.on = false;
      }
    });

    it("adds a question from under the questions on a phone, while editing too", async () => {
      phone.on = true;
      const addButton = () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Add question");
      try {
        await mount(loaderData());
        expect(container.querySelector("nav button[aria-label='Add question']")).toBeNull();
        await click(addButton());
        await click([...document.body.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === "Short answer"));
        expect(container.textContent).toContain("Draft of version 2");
        expect(addButton()).toBeTruthy();
      } finally {
        phone.on = false;
      }
    });

    it("leaves sharing and unpublishing to the feature that manages the form", async () => {
      await mount(loaderData({ managing: { label: "Fall hiring" } }));
      expect(actionLabels()).toEqual(["Preview", "Publish changes"]);
      expect(status()).toBe("Live");
      expect(container.textContent).toContain("Managed by Fall hiring");
      const rows = await overflow();
      for (const row of ["View live", "Copy form link", "QR code", "Unpublish"]) expect(rows).not.toContain(row);
    });

    it("leaves the results view with the answer filters cleared", async () => {
      await mount(loaderData(), "/forms/edit/f1?tab=responses&version=1&q=ada&a=k:is:A");
      const questions = [...container.querySelectorAll("nav[aria-label='Form view'] a")].find(
        (el) => el.textContent === "Questions",
      );
      await act(async () => void questions!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
      expect(container.querySelector("[data-testid=search]")!.textContent).toBe("");
    });

    it("has one tab row for Questions, Summary and Responses", async () => {
      await mount(loaderData());
      const group = container.querySelector("nav[aria-label='Form view']")!;
      expect(group.textContent).toContain("Questions");
      expect(group.textContent).toContain("Summary");
      expect(group.textContent).toContain("Responses");
    });
  });
});

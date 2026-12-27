// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/journeys/lib/journeys.server", () => ({}));
vi.mock("~/journeys/components/AccessDialog", () => ({ AccessDialog: () => <p>Access dialog</p> }));
const edit = vi.fn();
const publish = vi.fn();
const autosave = vi.hoisted(() => ({ draft: null as unknown, state: "saved", publishedTo: null as unknown, error: null as string | null }));
vi.mock("~/journeys/components/editor/useDraftAutosave", () => ({
  useDraftAutosave: (draft: unknown) => ({
    draft: autosave.draft ?? draft,
    edit,
    publish,
    state: autosave.state,
    error: autosave.error,
    pending: null,
    mergedCount: 0,
    publishedTo: autosave.publishedTo,
    publishing: false,
    retry: vi.fn(),
    resolve: vi.fn(),
  }),
}));
vi.mock("~/journeys/components/editor/EditorModuleList", () => ({ EditorModuleList: () => null }));

import JourneyEditorRoute from "../journeys.$domain.$journeyId.edit";
import { PageBarSlotProvider, usePageBarTargetSetters, usePageMenu } from "~/components/shell/page-bar-slot";
import type { PageMenuItem } from "~/components/shell/page-menu";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { mod } from "~/journeys/lib/__tests__/fixtures";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DRAFT = { id: "j1", title: "Old name", description: "", modules: [mod("a")] };
let host: HTMLElement;
let root: Root;
let menu: PageMenuItem[] = [];
const sent: unknown[] = [];

function Bar() {
  const { statusRef, actionsRef } = usePageBarTargetSetters();
  menu = usePageMenu().items.filter(Boolean) as PageMenuItem[];
  return (
    <>
      <div id="status" ref={statusRef} />
      <div id="actions" ref={actionsRef} />
    </>
  );
}

async function open(editor: Record<string, unknown> = {}) {
  const loaderData = {
    domain: { slug: "eng", name: "Engineering" },
    editor: { role: "owner", draft: DRAFT, published: null, version: "1", everPublished: false, learners: 0, staleDecks: [], ...editor },
  };
  const page = (
    <ToastProvider>
      <DialogProvider>
        <PageBarSlotProvider>
          <Bar />
          <JourneyEditorRoute {...({ loaderData } as unknown as React.ComponentProps<typeof JourneyEditorRoute>)} />
        </PageBarSlotProvider>
      </DialogProvider>
    </ToastProvider>
  );
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: page,
        action: async ({ request }) => {
          sent.push(await request.json());
          return { ok: true };
        },
      },
    ],
    { initialEntries: ["/?layout=list"] },
  );
  await act(async () => root.render(<RouterProvider router={router} />));
}

const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent === name)!;
const click = (el: HTMLElement) => act(async () => el.click());
const select = (key: string) => act(async () => (menu.find((i) => i.key === key) as { onSelect: () => void }).onSelect());

beforeEach(() => {
  Object.assign(autosave, { draft: null, state: "saved", publishedTo: null, error: null });
  sent.length = 0;
  edit.mockClear();
  publish.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("journey editor", () => {
  it("renames a journey in place", async () => {
    await open();
    const input = host.querySelector<HTMLInputElement>("h1 input[aria-label='Journey title']")!;
    expect(input.value).toBe("Old name");
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "New name");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => input.blur());
    expect(edit).toHaveBeenCalledTimes(1);
    expect(edit.mock.calls[0]![0](DRAFT).title).toBe("New name");
  });

  it("opens a live journey for editing, with nothing to publish until something changes", async () => {
    await open({ published: DRAFT });
    expect(host.querySelector("#status")!.textContent).toBe("LiveSaved");
    const go = button("Publish changes");
    expect(go.getAttribute("aria-disabled") ?? String(go.disabled)).toBe("true");
    expect(host.querySelector("h1 input")).not.toBeNull();
    expect(menu.map((i) => i.key)).not.toContain("discard");
    expect(menu.map((i) => i.key)).toEqual(expect.arrayContaining(["view-live", "access", "history", "settings", "unpublish", "delete"]));
  });

  it("lists what changed and who it reaches before publishing a live journey", async () => {
    await open({ published: { ...DRAFT, modules: [mod("a", [], { title: "Before" }), mod("z")] }, learners: 8 });
    expect(host.querySelector("#status")!.textContent).toBe("LiveChanges not publishedSaved");
    await click(button("Publish changes"));
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.textContent).toContain("EditedModule a");
    expect(dialog.textContent).toContain("RemovedModule z");
    expect(dialog.textContent).toContain("8 people already started. They keep the version they're on");
    expect(publish).not.toHaveBeenCalled();
    await click(button("Publish changes", dialog));
    expect(publish).toHaveBeenCalledOnce();
  });

  it("keeps Publish off while something needs fixing, and says what", async () => {
    await open({ draft: { ...DRAFT, modules: [mod("a", [], { pages: [] })] } });
    await click(button("Publish"));
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.textContent).toContain("Module a needs at least one page.");
    await click(button("Publish", dialog));
    expect(publish).not.toHaveBeenCalled();
  });

  it("has nothing to publish or discard once a journey with a Drive deck is live", async () => {
    const withDeck = (deck: object) => ({ ...DRAFT, modules: [mod("a", [], { deck: deck as never })] });
    await open({
      draft: withDeck({ pageId: "p", title: "Deck" }),
      published: withDeck({ pageId: "p", title: "Deck", copy: { themeId: "x", slides: [] } }),
    });
    expect(host.querySelector("#status")!.textContent).toBe("LiveSaved");
    expect(button("Publish changes").getAttribute("aria-disabled")).toBe("true");
    expect(menu.map((i) => i.key)).not.toContain("discard");
  });

  it.each([
    [true, "Discard changes?", "The draft goes back to the last published version."],
    [false, "Discard this journey?", "It has never been published, so it's deleted."],
  ])("says what discarding does to a journey that isn't live (published before: %s)", async (everPublished, heading, body) => {
    await open({ everPublished });
    await select("discard");
    expect(document.body.textContent).toContain(heading);
    expect(document.body.textContent).toContain(body);
  });

  it("asks before discarding, and says what is lost", async () => {
    await open({ published: { ...DRAFT, modules: [mod("a"), mod("z")] } });
    await select("discard");
    expect(document.body.textContent).toContain("You lose 1 edit: 1 module removed. The live version stays as it is.");
    await click(button("Discard"));
    expect(sent).toEqual([{ intent: "discard" }]);
  });

  it("leaves a changed Drive deck out of what discarding loses", async () => {
    await open({ published: { ...DRAFT, modules: [mod("a"), mod("z")] }, staleDecks: ["a"] });
    await select("discard");
    expect(document.body.textContent).toContain("You lose 1 edit: 1 module removed.");
  });

  it("offers no Discard when only a Drive deck changed, since there is nothing to put back", async () => {
    await open({ published: DRAFT, staleDecks: ["a"] });
    expect(menu.map((i) => i.key)).not.toContain("discard");
  });

  it.each([
    ["conflict", "Someone else changed this journey."],
    ["error", "Journey not found."],
  ])("closes the publish dialog on a %s, so the reason is in view", async (state, message) => {
    const editor = { published: { ...DRAFT, modules: [mod("z")] } };
    await open(editor);
    await click(button("Publish changes"));
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    Object.assign(autosave, { state, error: message });
    await open(editor);
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(host.textContent).toContain(message);
  });

  it("offers Publish changes when only a Drive deck changed", async () => {
    await open({ published: DRAFT, staleDecks: ["a"] });
    await click(button("Publish changes"));
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("EditedModule a");
  });

  it("keeps deleting and discarding a new draft to its owners", async () => {
    await open({ role: "editor" });
    expect(menu.map((i) => i.key)).not.toContain("delete");
    expect(menu.map((i) => i.key)).not.toContain("discard");
  });

  it("says how many people will be offered the update", async () => {
    autosave.publishedTo = { offered: 8 };
    await open({ published: DRAFT });
    expect(document.body.textContent).toContain("Published. 8 people will be offered the update.");
  });
});

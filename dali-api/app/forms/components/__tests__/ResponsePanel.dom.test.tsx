// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Activity, act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/ui/floating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui/floating")>()),
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
}));

import { ResponsePanel, type PanelResponse } from "~/forms/components/ResponsePanel";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";

const row = (n: number, over: Partial<PanelResponse> = {}): PanelResponse => ({
  id: `r${n}`,
  submissionId: `s${n}`,
  name: `Person ${n}`,
  subtitle: `Submitted May ${n}, 2026 · Version 2`,
  fields: [{ key: "a", label: "Why", value: `Because ${n}` }],
  canEdit: true,
  actions: createElement("button", { type: "button" }, "Delete response"),
  ...over,
});

const EDIT_DATA = {
  submissionId: "s2",
  respondent: "Person 2",
  form: { name: "Form", questions: [{ key: "a", type: "text", required: false, data: { label: "Why" } }] },
  versionNumber: 2,
  answers: { a: "Because 2" },
  blocks: null,
  baseUpdatedAt: "2026-12-07T10:00:00.000Z",
  edited: null,
};

const fetchMock = vi.fn();
const onSaved = vi.fn();
const onPrevPage = vi.fn();
const onNextPage = vi.fn();
let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

let setLiveRows: (rows: PanelResponse[]) => void;
let setHidden: (hidden: boolean) => void;

function Tab({ children }: { children: React.ReactNode }) {
  const [hidden, set] = useState(false);
  setHidden = set;
  return <Activity mode={hidden ? "hidden" : "visible"}>{children}</Activity>;
}

function Page({ rows: initial, withPages }: { rows: PanelResponse[]; withPages: boolean }) {
  const { id, open, close } = useRecordPanel("response");
  const [rows, setRows] = useState(initial);
  setLiveRows = setRows;
  return id ? (
    <ResponsePanel
      id={id}
      rows={rows}
      listLabel="Project bids"
      offset={10}
      total={30}
      onPrevPage={withPages ? onPrevPage : undefined}
      onNextPage={withPages ? onNextPage : undefined}
      onOpen={open}
      onClose={close}
      onSaved={onSaved}
    />
  ) : null;
}

async function mount(url: string, rows: PanelResponse[], withPages = false) {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <Tab>
                  <Page rows={rows} withPages={withPages} />
                </Tab>
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<RouterProvider router={router} />));
  await act(async () => {});
}

const rows3 = [row(1), row(2), row(3)];
const button = (label: string) =>
  ([...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === label || b.textContent === label) ?? null) as HTMLButtonElement | null;
const click = async (el: Element | null) => {
  await act(async () => (el as HTMLElement).click());
  await act(async () => {});
};
const panel = () => document.querySelector("[data-side-panel-slot] aside[data-side-panel=response]");
const position = () => panel()?.querySelector("[aria-live=polite]")?.textContent;
const side = () => new URLSearchParams(router.state.location.search).get("side");
const reply = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  onSaved.mockReset();
  onPrevPage.mockReset();
  onNextPage.mockReset();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("ResponsePanel", () => {
  it("shows the list and member in the header, then the member, submission line, Edit and answers", async () => {
    await mount("/?side=response:r2", rows3);
    const crumbs = panel()!.querySelector("nav[aria-label=Breadcrumb]")!;
    expect(crumbs.textContent).toBe("Project bids" + "Person 2");
    expect(panel()!.querySelector("h3")!.textContent).toBe("Person 2");
    expect(panel()!.textContent).toContain("Submitted May 2, 2026 · Version 2");
    expect(panel()!.textContent).toContain("Because 2");
    expect(button("Edit")).not.toBeNull();
    expect(button("Delete response")).not.toBeNull();
  });

  it("hides Edit when the response can't be edited", async () => {
    await mount("/?side=response:r1", [row(1, { canEdit: false })]);
    expect(button("Edit")).toBeNull();
  });

  it("steps through the rows as shown, with a position that counts from the page offset", async () => {
    await mount("/?side=response:r2", rows3);
    expect(position()).toBe("12 of 30");
    await click(button("Next"));
    expect(side()).toBe("response:r3");
    expect(panel()!.textContent).toContain("Because 3");
    await click(button("Previous"));
    await click(button("Previous"));
    expect(side()).toBe("response:r1");
  });

  it("stops at the start when there is no other page", async () => {
    await mount("/?side=response:r1", rows3);
    expect(button("Previous")!.disabled).toBe(true);
    expect(button("Next")!.disabled).toBe(false);
  });

  it("stops at the end when there is no other page", async () => {
    await mount("/?side=response:r3", rows3);
    expect(button("Next")!.disabled).toBe(true);
    expect(button("Previous")!.disabled).toBe(false);
  });

  it("hands the page edges to the surface when there are neighbouring pages", async () => {
    await mount("/?side=response:r3", rows3, true);
    await click(button("Next"));
    expect(onNextPage).toHaveBeenCalledTimes(1);
    expect(side()).toBe("response:r3");
  });

  it("hands the start of a page back to the surface too", async () => {
    await mount("/?side=response:r1", rows3, true);
    await click(button("Previous"));
    expect(onPrevPage).toHaveBeenCalledTimes(1);
  });

  it("renders nothing for a response it has never seen", async () => {
    await mount("/?side=response:gone", rows3);
    expect(panel()).toBeNull();
  });

  it("keeps a row a filter removed as Not in this list, with no Previous and Next to the first visible row", async () => {
    await mount("/?side=response:r2", rows3);
    await act(async () => setLiveRows([row(1), row(3)]));
    expect(position()).toBe("Not in this list");
    expect(panel()!.textContent).toContain("Because 2");
    expect(button("Previous")!.disabled).toBe(true);
    await click(button("Next"));
    expect(side()).toBe("response:r1");
  });

  it("edits in the panel, shows Unsaved changes, and saves with the base timestamp", async () => {
    await mount("/?side=response:r2", rows3);
    fetchMock.mockImplementationOnce(() => reply(200, EDIT_DATA));
    await click(button("Edit"));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/forms/responses/s2/edit");
    expect(button("Save")!.disabled).toBe(true);
    const input = panel()!.querySelector("input, textarea") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, "Changed");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(panel()!.textContent).toContain("Unsaved changes");
    fetchMock.mockImplementationOnce(() => reply(200, { ok: true }));
    await click(button("Save"));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      baseUpdatedAt: EDIT_DATA.baseUpdatedAt,
      changes: { a: "Changed" },
    });
    expect(onSaved).toHaveBeenCalled();
    expect(button("Edit")).not.toBeNull();
  });

  it("asks before stepping away from unsaved changes and keeps them on Keep editing", async () => {
    await mount("/?side=response:r2", rows3);
    fetchMock.mockImplementationOnce(() => reply(200, EDIT_DATA));
    await click(button("Edit"));
    const input = panel()!.querySelector("input, textarea") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, "Changed");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Next"));
    expect(document.body.textContent).toContain("Discard changes?");
    expect(side()).toBe("response:r2");
    await click(button("Keep editing"));
    expect(side()).toBe("response:r2");
    expect(panel()!.textContent).toContain("Unsaved changes");

    await click(button("Next"));
    await click(button("Discard"));
    expect(side()).toBe("response:r3");
    expect(button("Edit")).not.toBeNull();
    expect(panel()!.textContent).not.toContain("Unsaved changes");
  });

  it("steps without asking when nothing was changed", async () => {
    await mount("/?side=response:r2", rows3);
    fetchMock.mockImplementationOnce(() => reply(200, EDIT_DATA));
    await click(button("Edit"));
    await click(button("Next"));
    expect(document.body.textContent).not.toContain("Discard changes?");
    expect(side()).toBe("response:r3");
  });

  it("keeps an answer being edited when its window tab is left and shown again", async () => {
    fetchMock.mockImplementation(() => reply(200, EDIT_DATA));
    await mount("/?side=response:r2", rows3);
    await click(button("Edit"));
    const box = () => [...document.querySelectorAll<HTMLInputElement>("input, textarea")].find((i) => i.value.startsWith("Because"))!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), "Because of robots");
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => setHidden(true));
    await act(async () => setHidden(false));
    expect(box().value).toBe("Because of robots");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

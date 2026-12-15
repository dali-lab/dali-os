// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/ui/floating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui/floating")>()),
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
  Select: () => null,
  MultiSelect: () => null,
  Popover: () => null,
}));
vi.mock("~/components/os-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/os-chrome")>()),
  useOsChrome: () => ({ iconBtn: "" }),
}));
vi.mock("~/components/Modal", () => ({
  Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? children : null),
  MODAL_TITLE_CLASS: "",
  ModalFooter: ({ children }: { children: React.ReactNode }) => children,
  ModalHeader: ({ title }: { title: string }) => title,
}));

import { VersionResults } from "~/forms/components/VersionResults";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";

let root: Root;
let container: HTMLDivElement;

const response = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  createdAt: "2026-05-20T10:00:00.000Z",
  edited: false,
  deleteBlocked: null,
  editBlocked: null,
  deleteEffects: [],
  name: "Ada",
  email: "ada@example.edu",
  slot: null,
  submitterIp: null,
  partnerApplication: null,
  rows: [],
  ...over,
});

async function open(over: Record<string, unknown> = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const data = {
    versionId: "v1",
    isPartnerApplicationForm: false,
    totalCount: 1,
    matchCount: 1,
    page: 1,
    hasNext: false,
    columns: [],
    hiddenColumns: [],
    slotOptions: [],
    filterQuestions: [],
    responses: [response(over)],
  };
  const router = createMemoryRouter(
    [
      {
        path: "/forms/edit/f1",
        action: () => null,
        element: createElement(
          ToastProvider,
          null,
          createElement(
            DialogProvider,
            null,
            createElement(
              SidePanelSlotProvider,
              null,
              createElement(VersionResults, { formId: "f1", versionNumber: 1, results: data as never, lead: null }),
            ),
          ),
        ),
      },
    ],
    { initialEntries: ["/forms/edit/f1"] },
  );
  await act(async () => root.render(createElement(RouterProvider, { router })));
  await act(async () => container.querySelector("tbody tr")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("VersionResults delete and edited marker", () => {
  it("opens the clicked response in a side panel named by the url", async () => {
    await open();
    expect(container.querySelector("aside[data-side-panel=response]")).not.toBeNull();
    expect(container.querySelector("aside")!.textContent).toContain("Submitted");
    expect(container.querySelector("aside")!.textContent).toContain("Version 1");
  });

  it("offers Delete response in the detail", async () => {
    await open();
    expect(container.textContent).toContain("Delete response");
    expect(container.querySelector<HTMLInputElement>('input[name="intent"]')!.value).toBe("delete-form-response");
    expect(container.querySelector<HTMLInputElement>('input[name="submissionId"]')!.value).toBe("s1");
  });

  it("shows why instead of a button when the delete is refused", async () => {
    await open({ deleteBlocked: "Its partner application became a project." });
    expect(container.textContent).toContain("This response can't be deleted. Its partner application became a project.");
    expect(container.textContent).not.toContain("Delete response");
  });

  it("names what else the delete removes in the confirm", async () => {
    await open({ deleteEffects: ["Removes their project bids for this cycle."] });
    const button = [...container.querySelectorAll("button")].find((b) => b.textContent === "Delete response")!;
    await act(async () => button.click());
    expect(document.body.textContent).toContain(
      "Removes their project bids for this cycle. This can't be undone.",
    );
  });

  it("marks an edited response in the table and the detail", async () => {
    await open({ edited: true });
    expect(container.querySelector("td")!.parentElement!.textContent).toContain("Edited");
    expect(container.textContent!.match(/Edited/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it("shows no marker on an untouched response", async () => {
    await open();
    expect(container.querySelector("tbody tr")!.textContent).not.toContain("Edited");
  });

  it("offers Edit next to the answers, and edits that response inside the panel", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    await open();
    const edit = [...container.querySelectorAll("button")].find((b) => b.textContent === "Edit")!;
    await act(async () => edit.click());
    expect(fetchMock).toHaveBeenCalledWith("/api/forms/responses/s1/edit");
    vi.unstubAllGlobals();
  });

  it("hides Edit when the response fed an application", async () => {
    await open({ editBlocked: "Linked to an application or survey." });
    expect([...container.querySelectorAll("button")].some((b) => b.textContent === "Edit")).toBe(false);
  });
});

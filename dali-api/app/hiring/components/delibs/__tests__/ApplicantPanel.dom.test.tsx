// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { RouterProvider, createMemoryRouter } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { SidePanelSlotProvider, SidePanelSlotVisibility } from "~/components/side-panel/slot";
import { ApplicantPanel, applicantNav, delibsOrder } from "../ApplicantPanel";
import { docEditorEvents, loads, useFetcherMock } from "./applicant-fixtures";

vi.mock("react-router", async () => ({
  ...(await vi.importActual<typeof import("react-router")>("react-router")),
  useFetcher: () => useFetcherMock(),
}));
vi.mock("~/components/doc", () => ({
  DocEditor: ({ collab }: { collab: { documentName: string } }) => {
    useEffect(() => {
      docEditorEvents.mounts.push(collab.documentName);
      return () => void docEditorEvents.unmounts.push(collab.documentName);
    }, [collab.documentName]);
    return <div data-doc-editor={collab.documentName} />;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COLUMNS = ["No Decision", "Advance", "Reject"];
const COLUMN_ORDER = { "No Decision": ["da1", "da2"], Advance: [], Reject: ["da3", "da4"] };
const ORDER = delibsOrder(COLUMNS, COLUMN_ORDER);

let container: HTMLDivElement;
let root: Root;
let router: ReturnType<typeof createMemoryRouter>;

async function mount(url: string, props: Partial<Parameters<typeof ApplicantPanel>[0]> = {}) {
  router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <SidePanelSlotVisibility hidden={false}>
                  <ApplicantPanel order={ORDER} {...props} />
                </SidePanelSlotVisibility>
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
  await act(async () => {
    root.render(<RouterProvider router={router} />);
  });
  await act(async () => {});
}

const step = async (label: "Next" | "Previous") => {
  await act(async () => document.querySelector<HTMLElement>(`[aria-label='${label}']`)!.click());
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250));
  });
};
const side = () => new URLSearchParams(router.state.location.search).get("side");
const panel = () => document.querySelector("aside[data-side-panel=applicant]");

beforeEach(() => {
  loads.length = 0;
  docEditorEvents.mounts.length = 0;
  docEditorEvents.unmounts.length = 0;
});

afterEach(() => {
  if (root) act(() => root.unmount());
  container?.remove();
  document.body.innerHTML = "";
});

describe("delibsOrder", () => {
  it("flattens the columns in display order, then ids within each", () => {
    expect(ORDER).toEqual(["da1", "da2", "da3", "da4"]);
    expect(delibsOrder(["B", "A"], { A: ["x"], B: ["y", "z"] })).toEqual(["y", "z", "x"]);
  });

  it("skips columns with no saved order", () => {
    expect(delibsOrder(["A", "B"], { B: ["y"] })).toEqual(["y"]);
  });
});

describe("applicantNav", () => {
  const open = vi.fn();
  it("has no previous at the start and no next at the end", () => {
    const first = applicantNav(ORDER, "da1", open);
    expect(first.position).toBe("1 of 4");
    expect(first.prev).toBeUndefined();
    first.next!();
    expect(open).toHaveBeenLastCalledWith("da2");
    const last = applicantNav(ORDER, "da4", open);
    expect(last.position).toBe("4 of 4");
    expect(last.next).toBeUndefined();
    last.prev!();
    expect(open).toHaveBeenLastCalledWith("da3");
  });

  it("offers no stepping for an id outside the order", () => {
    expect(applicantNav(ORDER, "gone", open)).toEqual({});
  });
});

describe("ApplicantPanel", () => {
  it("renders nothing without an applicant in the url", async () => {
    await mount("/");
    expect(panel()).toBeNull();
  });

  it("loads the applicant and shows Delibs / name crumbs with the position", async () => {
    await mount("/?side=applicant:da1");
    expect(loads).toEqual(["/api/hiring/domain-applications/da1/full-context"]);
    const text = panel()!.textContent!;
    expect(text).toContain("Delibs");
    expect(text).toContain("Ada Lovelace");
    expect(text).toContain("1 of 4");
    expect(text).toContain("Engineering");
  });

  it("steps across columns in the order shown, and the url follows", async () => {
    await mount("/?side=applicant:da2");
    await step("Next");
    expect(side()).toBe("applicant:da3");
    expect(panel()!.textContent).toContain("Alan Turing");
    expect(panel()!.textContent).toContain("3 of 4");
    await step("Previous");
    expect(side()).toBe("applicant:da2");
  });

  it("disables stepping at both ends", async () => {
    await mount("/?side=applicant:da1");
    expect(document.querySelector<HTMLButtonElement>("[aria-label='Previous']")!.disabled).toBe(true);
    expect(document.querySelector<HTMLButtonElement>("[aria-label='Next']")!.disabled).toBe(false);
    act(() => root.unmount());
    container.remove();
    await mount("/?side=applicant:da4");
    expect(document.querySelector<HTMLButtonElement>("[aria-label='Next']")!.disabled).toBe(true);
  });

  it("remounts the body, and its collaborative editor, for each step", async () => {
    await mount("/?side=applicant:da1", { editable: true, collabToken: "tok", userName: "Lead" });
    expect(docEditorEvents.mounts).toEqual(["domainApplication:da1:prepNote"]);
    await step("Next");
    expect(docEditorEvents.unmounts).toEqual(["domainApplication:da1:prepNote"]);
    expect(docEditorEvents.mounts).toEqual(["domainApplication:da1:prepNote", "domainApplication:da2:prepNote"]);
    expect(document.querySelectorAll("[data-applicant-body]")).toHaveLength(1);
    expect(document.querySelector("[data-applicant-body]")!.getAttribute("data-applicant-body")).toBe("da2");
  });

  it("shows the prep note editor only when editable", async () => {
    await mount("/?side=applicant:da1", { collabToken: "tok", userName: "Lead" });
    expect(document.querySelector("[data-doc-editor]")).toBeNull();
  });

  it("closes from the Delibs crumb and removes the panel from the url", async () => {
    await mount("/?side=applicant:da1");
    const crumb = [...document.querySelectorAll<HTMLButtonElement>("nav[aria-label=Breadcrumb] button")].find(
      (b) => b.textContent === "Delibs",
    )!;
    await act(async () => crumb.click());
    await act(async () => {});
    expect(router.state.location.search).toBe("");
    expect(panel()).toBeNull();
  });

  it("stacks every section in one column", async () => {
    await mount("/?side=applicant:da1");
    expect(panel()!.innerHTML).not.toContain("lg:grid-cols-3");
  });
});

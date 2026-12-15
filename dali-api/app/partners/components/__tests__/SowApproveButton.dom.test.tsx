// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { SowApproveButton } from "../SowApproveButton";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let posted: FormData[];

async function mount(label: "Approve" | "Approve changes", reply: Record<string, unknown> = { ok: true }) {
  posted = [];
  const Page = () => createElement(DialogProvider, null, createElement(SowApproveButton, { label }));
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: Page,
      loader: () => null,
      action: async ({ request }) => {
        posted.push(await request.formData());
        return reply;
      },
    },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(createElement(Stub, { initialEntries: ["/"] })));
  await act(async () => {});
}

const button = (text: string) =>
  Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).find((b) => b.textContent === text)!;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

describe("SowApproveButton", () => {
  it("shows the label it is given", async () => {
    await mount("Approve changes");
    expect(button("Approve changes")).toBeTruthy();
  });

  it("confirms before posting sow-accept", async () => {
    await mount("Approve");
    await act(async () => button("Approve").click());
    expect(document.body.textContent).toContain("Approve the statement of work?");
    expect(document.body.textContent).toContain("The DALI team gets an email saying this version works for you");
    expect(posted).toHaveLength(0);
    const confirm = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.textContent === "Approve").pop()!;
    await act(async () => confirm.click());
    await act(async () => {});
    expect(posted).toHaveLength(1);
    expect(posted[0].get("intent")).toBe("sow-accept");
  });

  it("posts nothing when cancelled", async () => {
    await mount("Approve");
    await act(async () => button("Approve").click());
    await act(async () => button("Cancel").click());
    await act(async () => {});
    expect(posted).toHaveLength(0);
  });

  it("uses the changes title for Approve changes", async () => {
    await mount("Approve changes");
    await act(async () => button("Approve changes").click());
    expect(document.body.textContent).toContain("Approve the changes?");
  });

  it("shows the action's error", async () => {
    await mount("Approve", { error: "Can't move" });
    await act(async () => button("Approve").click());
    const confirm = Array.from(document.body.querySelectorAll<HTMLButtonElement>("button")).filter((b) => b.textContent === "Approve").pop()!;
    await act(async () => confirm.click());
    await act(async () => {});
    expect(document.body.textContent).toContain("Can't move");
  });
});

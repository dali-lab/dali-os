// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));
vi.mock("../SubmitWarningModal", () => ({
  SubmitWarningModal: ({ member }: { member: { name: string } }) =>
    createElement("div", { "data-testid": "warning-modal" }, member.name),
}));

import { MentorNoteView, type MentorNoteData } from "../MentorNoteView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base: MentorNoteData = {
  id: "n1",
  pageId: "p1",
  weekOfIso: "2026-11-02T00:00:00Z",
  weekNumber: 6,
  contentJson: null,
  vibe: null,
  mentor: { id: "m1", firstName: "Admin", lastName: "User" },
  mentee: { id: "u1", firstName: "Mira", lastName: "Chen" },
  projectName: "Proj",
  termCode: "26F",
  domainDisplay: "Eng",
  canEdit: true,
  canWarn: true,
  collabToken: null,
  userName: "Admin User",
};

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function mount(data: MentorNoteData) {
  const Stub = createRoutesStub([{ path: "/", Component: () => createElement(MentorNoteView, { data }) }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

const button = (label: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label)) as HTMLButtonElement | undefined;

describe("MentorNoteView warnings", () => {
  it("offers a warning button that opens the submit dialog for the mentee", async () => {
    await mount(base);
    await act(async () => button("Submit a warning")!.click());
    expect(container.querySelector("[data-testid=warning-modal]")?.textContent).toBe("Mira Chen");
  });

  it("hides the warning button when the viewer cannot warn", async () => {
    await mount({ ...base, canWarn: false });
    expect(button("Submit a warning")).toBeUndefined();
  });

  it("prompts for a warning when the week is marked concerning", async () => {
    await mount({ ...base, vibe: "Bad" });
    expect(container.textContent).toContain("marked concerning");
  });

  it("shows no concerning prompt for other vibes", async () => {
    await mount({ ...base, vibe: "Good" });
    expect(container.textContent).not.toContain("marked concerning");
  });

  it("shows no concerning prompt when the viewer cannot warn", async () => {
    await mount({ ...base, vibe: "Bad", canWarn: false });
    expect(container.textContent).not.toContain("marked concerning");
  });
});

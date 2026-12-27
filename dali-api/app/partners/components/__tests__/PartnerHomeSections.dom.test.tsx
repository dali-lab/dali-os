// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { ApplicationRows, ProjectCards, WaitingOnYou } from "../PartnerHomeSections";
import type { HomeApplication, HomeProjectCard } from "~/partners/lib/partner-home.server";

vi.setSystemTime(new Date("2026-12-20T16:00:00Z"));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function mount(node: React.ReactElement) {
  const Stub = createRoutesStub([{ path: "/", Component: () => node }]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const card = (over: Partial<HomeProjectCard> = {}): HomeProjectCard => ({
  id: "p1",
  name: "Atlas",
  iconEmoji: "🚀",
  ended: false,
  contextLine: "Fall 2026 · Week 6 of 10",
  nextLine: "Next: Midterm demos on Nov 2",
  ...over,
});

const application = (over: Partial<HomeApplication> = {}): HomeApplication => ({
  id: "a1",
  title: "Atlas",
  iconEmoji: "🚀",
  stage: "Accepted",
  sowState: "Shared",
  createdAt: "2026-10-01T15:00:00.000Z",
  resultingProjectId: null,
  submittedBy: "Ada Lovelace",
  termCodes: ["27W"],
  nextMeetingAt: null,
  isApplicant: true,
  isSigner: true,
  signerName: "Ada Lovelace",
  hasContract: false,
  ...over,
});

describe("WaitingOnYou", () => {
  it("renders nothing when nothing is waiting", async () => {
    await mount(createElement(WaitingOnYou, { items: [] }));
    expect(container.textContent).toBe("");
  });

  it("lists each item with its action link", async () => {
    await mount(
      createElement(WaitingOnYou, {
        items: [
          { key: "k", kind: "contract", title: "Contract for Atlas", detail: "The contract is ready for a signature.", href: "/partner/applications/a1/sign-contract", actionLabel: "Sign" },
        ],
      }),
    );
    expect(container.querySelector("h2")?.textContent).toBe("Waiting on you");
    expect(container.textContent).toContain("Contract for Atlas");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/partner/applications/a1/sign-contract");
    expect(container.querySelector("a")?.textContent).toBe("Sign");
  });
});

describe("ProjectCards", () => {
  it("shows the emoji, term line and next milestone, with no cover image", async () => {
    await mount(createElement(ProjectCards, { projects: [card()] }));
    expect(container.textContent).toContain("🚀");
    expect(container.textContent).toContain("Fall 2026 · Week 6 of 10");
    expect(container.textContent).toContain("Next: Midterm demos on Nov 2");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/partner/projects/p1");
    expect(container.textContent).not.toContain("Wrapped up");
  });

  it("marks an ended project as wrapped up", async () => {
    await mount(
      createElement(ProjectCards, {
        projects: [card({ ended: true, iconEmoji: null, contextLine: "Spring 2026 · ended Jun 9", nextLine: "Final build and handoff notes are in the project's Drive." })],
      }),
    );
    expect(container.textContent).toContain("Wrapped up");
    expect(container.textContent).toContain("Final build and handoff notes are in the project's Drive.");
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("renders nothing without projects", async () => {
    await mount(createElement(ProjectCards, { projects: [] }));
    expect(container.textContent).toBe("");
  });
});

describe("ApplicationRows", () => {
  it("shows the byline, status phrase and stage pill", async () => {
    await mount(createElement(ApplicationRows, { applications: [application()] }));
    expect(container.textContent).toContain("Submitted by Ada Lovelace on Oct 1 · for Winter 2027");
    expect(container.textContent).toContain("Statement of work ready");
    expect(container.textContent).toContain("Accepted");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/partner/applications/a1");
  });
});

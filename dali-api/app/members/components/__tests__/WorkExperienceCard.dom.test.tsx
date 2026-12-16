// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { WorkExperienceCard } from "~/members/components/MemberProfileView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const job = {
  id: "w1",
  company: "Figma",
  position: "Product Designer",
  description: null,
  location: null,
  workMode: null,
  startMonth: "2024-08",
  endMonth: null,
};

async function mount(props: Partial<Parameters<typeof WorkExperienceCard>[0]>) {
  const all: Parameters<typeof WorkExperienceCard>[0] = {
    memberId: "u1",
    experiences: [],
    canEdit: false,
    isSelf: false,
    resume: null,
    ...props,
  };
  const Stub = createRoutesStub([
    { path: "/", Component: () => createElement(DialogProvider, null, createElement(WorkExperienceCard, all)) },
  ]);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(Stub, { initialEntries: ["/"] }));
  });
}

describe("WorkExperienceCard", () => {
  it("is hidden from visitors when there is no work history", async () => {
    await mount({});
    expect(container.textContent).toBe("");
  });

  it("shows the owner the card with Add and no filler text", async () => {
    await mount({ canEdit: true, isSelf: true });
    expect(container.textContent).toContain("Work experience");
    expect(container.textContent).toContain("+ Add");
    expect(container.textContent).not.toContain("Nothing here yet");
  });

  it("lists each job for visitors", async () => {
    await mount({ experiences: [job] as never });
    expect(container.textContent).toContain("Product Designer");
    expect(container.textContent).toContain("Figma");
  });
});

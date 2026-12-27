// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { WorkExperienceCard, showsWorkCard } from "~/members/components/MemberProfileView";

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

  it("shows the owner an empty card with Add and None yet", async () => {
    await mount({ canEdit: true, isSelf: true });
    expect(container.textContent).toContain("Work experience");
    expect(container.textContent).toContain("+ Add");
    expect(container.textContent).toContain("None yet");
  });

  it("drops None yet once there is a job", async () => {
    await mount({ canEdit: true, isSelf: true, experiences: [job] as never });
    expect(container.textContent).not.toContain("None yet");
  });

  it("lists each job for visitors", async () => {
    await mount({ experiences: [job] as never });
    expect(container.textContent).toContain("Product Designer");
    expect(container.textContent).toContain("Figma");
  });

  it("gives Add and each job's menu a 44px tall tap area on touch screens", async () => {
    await mount({ canEdit: true, isSelf: true, experiences: [job] as never });
    const buttons = [...container.querySelectorAll("button")];
    const named = (name: string) => buttons.find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
    expect(named("+ Add").className).toContain("touch:before:-inset-y-[13px]");
    expect(named("Change Product Designer").className).toContain("touch:before:-inset-y-[9px]");
  });

  it("closes the Add job dialog with the shared footer's Cancel, the same as Edit profile", async () => {
    await mount({ canEdit: true, isSelf: true, experiences: [job] as never });
    const add = [...container.querySelectorAll("button")].find((b) => b.textContent === "+ Add")!;
    await act(async () => add.click());
    const cancel = [...document.querySelectorAll<HTMLButtonElement>("[role='dialog'] button")].find((b) => b.textContent === "Cancel")!;
    expect(cancel.className).toContain("os-btn-ghost");
    expect(cancel.className).not.toContain("dali-btn--ghost");
  });

  it("names each job's menu after the job, one button per job", async () => {
    await mount({
      canEdit: true,
      isSelf: true,
      experiences: [job, { ...job, id: "w2", position: "Design Intern" }] as never,
    });
    const names = [...container.querySelectorAll("li button")].map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Change Product Designer", "Change Design Intern"]);
  });

  it("wraps a long location, link or email in a job instead of cutting it off", async () => {
    const url = "https://www.figma.com/file/aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789/Design-System-Accessibility-Audit";
    await mount({
      experiences: [{ ...job, location: "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch, Wales", description: url }] as never,
    });
    const desc = [...container.querySelectorAll("p")].find((p) => p.textContent === url)!;
    expect(desc.className).toContain("wrap-anywhere");
    const place = [...container.querySelectorAll("p")].find((p) => p.textContent?.includes("Llanfair"))!;
    expect(place.closest("li")!.querySelector("div.wrap-anywhere")).not.toBeNull();
  });

  it("puts the role and dates on one line and the company and place on the next, so neither side is empty", async () => {
    await mount({ experiences: [{ ...job, location: "New York, NY" }] as never });
    const [title, dates, company, place] = [...container.querySelectorAll("li p")];
    expect(title.textContent).toBe(job.position);
    expect(title.className).toContain("font-medium");
    expect(title.className).not.toContain("font-semibold");
    expect(dates.className).toContain("tabular-nums");
    expect(dates.className).toContain("text-os-grey");
    expect(company.textContent).toBe(job.company);
    expect(place.textContent).toBe("New York, NY");
    expect(place.className).toContain("@xs:text-right");
    // The role and the dates sit in the same row, the company and place in the next.
    expect(title.parentElement).toBe(dates.parentElement);
    expect(company.parentElement).toBe(place.parentElement);
    expect(title.parentElement).not.toBe(company.parentElement);
  });
});

describe("showsWorkCard", () => {
  it("agrees with the card, so the profile grid can give its column to Roles when the card is gone", () => {
    expect(showsWorkCard([], false, null)).toBe(false);
    expect(showsWorkCard([], true, null)).toBe(true);
    expect(showsWorkCard([{ id: "w" } as never], false, null)).toBe(true);
  });
});

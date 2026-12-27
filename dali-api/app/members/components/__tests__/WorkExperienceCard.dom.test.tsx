// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { DialogProvider } from "~/components/ui/dialog";
import { WorkExperienceCard, showsWorkCard } from "~/members/components/WorkExperienceCard";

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

  it("gives the owner Add and Import on an empty card", async () => {
    await mount({ canEdit: true, isSelf: true });
    expect(container.textContent).toContain("Work experience");
    expect(container.textContent).toContain("No work experience yet.");
    expect([...container.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Import", "Add"]);
  });

  it("lists each job for visitors", async () => {
    await mount({ experiences: [job] as never });
    expect(container.textContent).toContain("Product Designer");
    expect(container.textContent).toContain("Figma");
  });

  it("keeps Import, and everything else that changes the list, from people who can't use it", async () => {
    await mount({ canEdit: true, experiences: [job] as never });
    expect(container.textContent).not.toContain("Import");
    act(() => root.unmount());
    container.remove();
    await mount({ experiences: [job] as never });
    expect(container.querySelectorAll("button")).toHaveLength(0);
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
    expect(company.textContent).toBe(job.company);
    expect(place.textContent).toBe("New York, NY");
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

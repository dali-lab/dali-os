// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { AddPairForm, type RosterData } from "../pair-editing";
import { PairingReviewPanel } from "../PairingReviewPanel";

const member = (id: string, firstName: string, isMentor: boolean, over = {}) => ({
  id, firstName, lastName: "Lee", photoUrl: `https://img.test/${id}.png`, domainId: "d", level: isMentor ? ("P3" as const) : ("P1" as const), isMentor, ...over,
});
const roster: RosterData = {
  domains: [{ id: "d", code: "DES", displayName: "Design" }],
  members: [member("mentee", "Mia", false), member("m1", "Ada", true), member("m2", "Bo", true, { external: true, photoUrl: null })],
};
const pairs = [
  {
    id: "p1",
    manual: false,
    mentor: { id: "old", firstName: "Olga", lastName: "Lee", photoUrl: "https://img.test/old.png" },
    mentee: { id: "mentee", firstName: "Mia", lastName: "Lee" },
    domain: roster.domains[0],
  },
];

const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const photo = (el: HTMLElement) => el.querySelector("img")?.getAttribute("src") ?? null;

afterEach(() => vi.unstubAllGlobals());

describe("PairingReviewPanel", () => {
  it("lists mentors with their photo and how many mentees they have", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("/roster") ? roster : { pairs })));
    let container!: HTMLElement;
    await act(async () => {
      container = renderDom(<PairingReviewPanel projectId="p" termId="t" cycleId="c" />).container;
    });
    await act(async () => {});
    click(container.querySelector("button[aria-haspopup]")!);
    const [unpaired, old, ada, bo] = options();
    expect(unpaired.textContent).toContain("Unpaired");
    expect(old.textContent).toContain("Olga Lee");
    expect(photo(old)).toContain("old.png");
    expect(ada.textContent).toContain("0 mentees");
    expect(photo(ada)).toContain("m1.png");
    expect(bo.textContent).toContain("External, 0 mentees");
    expect(photo(bo)).toBeNull();
  });
});

describe("AddPairForm", () => {
  it("shows a photo beside each mentee and mentor", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    const { container } = renderDom(<AddPairForm projectId="p" termId="t" roster={roster} busy={false} onAdd={() => {}} />);
    click(container.querySelector('button[aria-label="Domain"]')!);
    click(options()[1]);
    click(container.querySelector('button[aria-label="Mentor"]')!);
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining("Mentor…"), expect.stringMatching(/Mia Lee.*P1/), expect.stringMatching(/Ada Lee.*P3/), expect.stringMatching(/Bo Lee.*P3/)]);
    expect(photo(options()[1])).toContain("mentee.png");
  });
});

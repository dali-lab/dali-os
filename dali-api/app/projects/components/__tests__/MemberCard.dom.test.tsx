// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderDom, click } from "~/test-utils/render";
import { renderToStaticMarkup } from "react-dom/server";
import { MemberCard, MemberCardPreview } from "../MemberCard";
import type { MemberCardModel } from "../../lib/staffing-board";

const card = {
  userId: "u1",
  columnKey: "__unassigned__",
  firstName: "Ada",
  lastName: "Lovelace",
  email: null,
  photoUrl: null,
  isAdmin: false,
  coreTitles: [],
  domainLevels: [],
  level: null,
  assignmentDomainIds: [],
  topPreferences: [],
  unresolvedBid: false,
} as unknown as MemberCardModel;

function mount(extra: Partial<Parameters<typeof MemberCard>[0]> = {}) {
  const onOpenBid = vi.fn();
  const view = renderDom(
    <MemberCard card={card} projectNames={{}} onOpenBid={onOpenBid} draggable dragHandleProps={{}} isDragging={false} {...extra} />,
  );
  return { ...view, onOpenBid };
}

const moveButton = (root: ParentNode) => root.querySelector<HTMLButtonElement>("button[aria-label='Move to']");

describe("MemberCard Move to", () => {
  it("shows Move to only on touch screens", () => {
    const { container } = mount({ moveTargets: [{ key: "p1", label: "Atlas" }], onMove: vi.fn() });
    const wrapper = moveButton(container)!.closest("span.hidden")!;
    expect(wrapper.className).toContain("touch:inline-flex");
  });

  it("moves the member to the picked column without opening their bid", () => {
    const onMove = vi.fn();
    const { container, onOpenBid } = mount({
      moveTargets: [
        { key: "p1", label: "Atlas" },
        { key: "p2", label: "Beacon" },
      ],
      onMove,
    });
    click(moveButton(container)!);
    const item = [...document.body.querySelectorAll("[role='menuitem']")].find((el) => el.textContent?.includes("Beacon"))!;
    click(item);
    expect(onMove).toHaveBeenCalledWith("p2");
    expect(onOpenBid).not.toHaveBeenCalled();
  });

  it("has no Move to for viewers who cannot move people", () => {
    const { container } = mount();
    expect(moveButton(container)).toBeNull();
  });
});

describe("MemberCard domain strip", () => {
  it("only covers its chips, so a click beside them opens the bid", () => {
    const { container } = mount({ canEditDomains: true, allDomains: [], onAddDomain: vi.fn() });
    const strip = container.querySelector("[data-testid='member-domain-strip']")!;
    expect(strip.className.split(" ")).toContain("self-start");
  });
});

describe("MemberCard level menu", () => {
  it("marks the hired level and flags higher levels as promotions", () => {
    const onChangeDomainLevel = vi.fn();
    mount({
      card: { ...card, domainLevels: [{ domainId: "d1", domainName: "Fullstack Dev", level: "P1" }] },
      canEditDomains: true,
      allDomains: [{ id: "d1", name: "Fullstack Dev" }],
      onChangeDomainLevel,
    });
    click(document.body.querySelector<HTMLButtonElement>("[aria-label='Level for Fullstack Dev']")!);
    const option = (l: string) =>
      [...document.body.querySelectorAll("[role='option']")].find((el) => el.textContent?.startsWith(l))!;
    expect(option("P1").textContent).toBe("P1Hired level");
    expect(option("P2").textContent).toBe("P2Promotion");
    expect(option("P3").querySelector("svg.text-os-amber")).not.toBeNull();
    expect(option("P1").querySelector("svg.text-os-amber")).toBeNull();
    click(option("P3") as HTMLElement);
    expect(onChangeDomainLevel).toHaveBeenCalledWith("d1", "P3");
  });

  it("calls a level below the hired one lower, with no promotion mark", () => {
    mount({
      card: { ...card, domainLevels: [{ domainId: "d1", domainName: "Fullstack Dev", level: "P3" }] },
      canEditDomains: true,
      allDomains: [{ id: "d1", name: "Fullstack Dev" }],
      onChangeDomainLevel: vi.fn(),
    });
    click(document.body.querySelector<HTMLButtonElement>("[aria-label='Level for Fullstack Dev']")!);
    const p1 = [...document.body.querySelectorAll("[role='option']")].find((el) => el.textContent?.startsWith("P1"))!;
    expect(p1.textContent).toBe("P1Lower level");
    expect(p1.querySelector("svg.text-os-amber")).toBeNull();
  });
});

const placed = {
  ...card,
  columnKey: "p1",
  domainLevels: [{ domainId: "eng", domainName: "Engineering", level: "P2" }],
  assignmentDomainIds: ["eng"],
  topPreferences: [
    { projectId: "p1", rank: 1 },
    { projectId: "p2", rank: 2 },
  ],
} as unknown as MemberCardModel;

describe("MemberCard layout", () => {
  it("opens the member's bid from the card, whose name reads as a link without an underline", () => {
    const { container, onOpenBid } = mount({ card: placed, projectNames: { p1: "Atlas", p2: "Beacon" } });
    const name = [...container.querySelectorAll("span")].find((el) => el.textContent === "Ada Lovelace")!;
    expect(name.className).not.toContain("underline");
    expect(name.className).toContain("cursor-pointer");
    expect(name.className).not.toMatch(/hover:text-|text-os-red|text-destructive|transition-colors/);
    click(container.querySelector("[role=button]")!);
    expect(onOpenBid).toHaveBeenCalledTimes(1);
  });

  it("removes with a named Remove button that does not open the bid", () => {
    const onRemove = vi.fn();
    const { container, onOpenBid } = mount({ card: placed, onRemove });
    const remove = container.querySelector<HTMLButtonElement>("button[aria-label='Remove Ada Lovelace from project']")!;
    expect(remove.textContent).toBe("");
    click(remove);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onOpenBid).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain("×");
  });

  it("colors the role chip by domain instead of a plain grey fill", () => {
    const { container } = mount({ card: placed });
    const chip = container.querySelector("[data-testid=member-domain-strip] span[aria-label]")!;
    expect(chip.className).toContain("--os-role-");
    expect(chip.className).not.toContain("bg-muted");
  });

  it("greys a domain the member is eligible in but not staffed in", () => {
    const both = {
      ...placed,
      domainLevels: [
        { domainId: "eng", domainName: "Engineering", level: "P2" },
        { domainId: "des", domainName: "Design", level: "P1" },
      ],
    } as unknown as MemberCardModel;
    const { container } = mount({ card: both });
    const chips = [...container.querySelectorAll("[data-testid=member-domain-strip] span[aria-label]")];
    expect(chips[0].className).toContain("--os-role-");
    expect(chips[1].className).toContain("bg-muted");
  });

  it("puts the mentor marker in the top right, beside the name and not in the role row", () => {
    const { container } = mount({ card: placed, mentorSlot: <button>Mentee</button> });
    expect(container.querySelector("[data-testid=member-domain-strip]")!.textContent).not.toContain("Mentee");
    const marker = [...container.querySelectorAll("button")].find((b) => b.textContent === "Mentee")!;
    const cluster = marker.parentElement!.parentElement!;
    expect(cluster.className).toMatch(/flex-shrink-0/);
    expect(cluster.previousElementSibling!.className).toMatch(/flex-1/);
  });

  it("shows Remove as a small red circle in the top right corner, revealed on hover, focus and touch", () => {
    const { container } = mount({ card: placed, onRemove: vi.fn(), mentorSlot: <button>Mentee</button> });
    const remove = container.querySelector<HTMLButtonElement>("button[aria-label='Remove Ada Lovelace from project']")!;
    expect(remove.className).toMatch(/\brounded-full\b/);
    expect(remove.className).toMatch(/\bbg-os-red\/15\b/);
    expect(remove.className).toMatch(/\babsolute\b/);
    expect(remove.className).toMatch(/-top-1\.5/);
    expect(remove.className).toMatch(/-right-1\.5/);
    expect(remove.className).not.toMatch(/\bw-full\b/);
    expect(remove.className).toMatch(/group-hover\/card:opacity-100/);
    expect(remove.className).toMatch(/focus-visible:opacity-100/);
    expect(remove.className).toMatch(/touch:opacity-100/);
    expect(remove.querySelector("svg")).not.toBeNull();
    const mentee = [...container.querySelectorAll("button")].find((b) => b.textContent === "Mentee")!;
    expect(mentee.contains(remove)).toBe(false);
    expect(mentee.parentElement!.className).toMatch(/\bmr-1\b/);
  });

  it("lifts the card with a shadow on hover and shows Remove only for the hovered card", () => {
    const { container } = mount({ card: placed, onRemove: vi.fn() });
    const remove = container.querySelector<HTMLButtonElement>("[data-testid='member-remove']")!;
    expect(remove.className).toContain("group-hover/card:opacity-100");
    expect(remove.className).not.toContain("group-focus-within");
    expect(remove.className).toContain("bg-os-red/15");
    expect(remove.className).not.toContain("wobble");
    const card = container.querySelector<HTMLElement>("[aria-label$=\"'s bid\"]")!;
    expect(card.className).toContain("group/card");
    expect(card.className).toContain("hover:shadow-");
    expect(card.className).not.toContain("after:");
  });

  it("keeps the card shape and elevation on the floating drag copy", () => {
    const html = renderToStaticMarkup(<MemberCardPreview card={placed} projectNames={{}} />);
    expect(html).toContain("rounded-os-item");
    expect(html).toContain("shadow-[");
    expect(html).toContain("w-60");
    expect(html).not.toContain("bg-os-card");
  });

  it("numbers the rank list in the body font, not tabular figures", () => {
    const { container } = mount({ card: placed });
    const rank = container.querySelector("ol li span");
    expect(rank?.className ?? "").not.toContain("tabular-nums");
  });

  it("keeps the top row clear of the Remove circle, and stacks touch Move under the marker so the name keeps its width", () => {
    const { container } = mount({
      card: placed,
      onRemove: vi.fn(),
      mentorSlot: <button>Mentee</button>,
      moveTargets: [{ key: "x", label: "X" }],
      onMove: vi.fn(),
    });
    const row = container.querySelector("[role=button]")!.firstElementChild as HTMLElement;
    expect(row.className).toMatch(/\bpr-1\.5\b/);
    const cluster = [...container.querySelectorAll("button")].find((b) => b.textContent === "Mentee")!.parentElement!.parentElement!;
    expect(cluster.className).toMatch(/flex-col/);
    expect(cluster.querySelector("button[aria-label='Move to']")).not.toBeNull();
    const noRemove = mount({ card: placed });
    expect((noRemove.container.querySelector("[role=button]")!.firstElementChild as HTMLElement).className).not.toMatch(/pr-1\.5/);
  });

  it("Add domain is an always-visible outline ghost button matching the chip radius", () => {
    const { container } = mount({
      card: placed,
      canEditDomains: true,
      allDomains: [{ id: "des", name: "Design" }],
      onAddDomain: vi.fn(),
    });
    const add = container.querySelector<HTMLElement>("button[aria-label='Add domain']")!;
    expect(add.className).toMatch(/\bborder\b/);
    expect(add.className).toMatch(/border-os-container/);
    expect(add.className).toMatch(/rounded-os-item/);
    expect(add.className).toMatch(/whitespace-nowrap/);
    expect(add.className).not.toMatch(/\bw-0\b|opacity-0|group-hover|overflow-hidden/);
    expect(add.querySelector("svg")).not.toBeNull();
  });

  it("pads the card evenly on every side and never clips its content", () => {
    const { container } = mount({ card: placed, onRemove: vi.fn() });
    const card = container.querySelector<HTMLElement>("[role=button]")!;
    expect(card.className).toMatch(/\bp-3\b/);
    expect(card.className).not.toMatch(/overflow-|\bpb-|\bpt-|\bpx-|\bpy-/);
    expect(container.innerHTML).not.toMatch(/-mb-3|-mt-2\.5/);
  });

  it("places Add domain next to the domain chips in the same row", () => {
    const { container } = mount({
      card: placed,
      canEditDomains: true,
      allDomains: [{ id: "des", name: "Design" }],
      onAddDomain: vi.fn(),
    });
    const strip = container.querySelector("[data-testid=member-domain-strip]")!;
    const add = strip.querySelector("button[aria-label='Add domain']")!;
    expect(add.textContent).toBe("Add domain");
    expect(add.previousElementSibling!.getAttribute("aria-label")).toMatch(/Engineering/);
  });

  it("keeps the name untruncated", () => {
    const { container } = mount({ card: placed, onRemove: vi.fn() });
    const name = [...container.querySelectorAll("span")].find((e) => e.textContent === "Ada Lovelace")!;
    expect(name.className).not.toMatch(/truncate/);
  });

  it("centers domain chips with a fixed line height and comfortable padding", () => {
    const { container } = mount({ card: placed });
    const chip = container.querySelector("[data-testid=member-domain-strip] [aria-label]")!;
    expect(chip.className).toMatch(/items-center/);
    expect(chip.className).toMatch(/py-1\.5/);
    expect(chip.className).not.toMatch(/rounded-full/);
    expect(chip.className).toMatch(/rounded-os-item/);
    expect(chip.className).toMatch(/leading-4/);
  });

  it("shows who the member is paired with under their roles", () => {
    const { container } = mount({ card: placed, pairLine: <a href="/x">Mentored by Riley</a> });
    expect(container.textContent).toContain("Mentored by Riley");
  });

  it("lists ranked projects in plain type with this column's pick emphasised", () => {
    const { container } = mount({ card: placed, projectNames: { p1: "Atlas", p2: "Beacon" } });
    const rows = [...container.querySelectorAll("ol > li")];
    expect(rows.map((r) => r.textContent)).toEqual(["1Atlas", "2Beacon"]);
    expect(rows[0].className).toContain("text-foreground");
    expect(rows[1].className).not.toContain("text-foreground");
    expect(container.querySelector("ol")!.className).toContain("text-xs");
  });
});

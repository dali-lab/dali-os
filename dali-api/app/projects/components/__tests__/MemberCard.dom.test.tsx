// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { renderDom, click } from "~/test-utils/render";
import { MemberCard } from "../MemberCard";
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

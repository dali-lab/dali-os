// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { act } from "react";

vi.mock("react-router", () => ({
  Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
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
  manuallyAdded: false,
} as MemberCardModel;

const fullstack = { domainId: "d1", domainName: "Fullstack Dev", level: "P2" as const };
const design = { domainId: "d2", domainName: "UI/UX Design", level: "P1" as const };
const placed: MemberCardModel = {
  ...card,
  columnKey: "p1",
  domainLevels: [fullstack, design],
  assignmentDomainIds: ["d1"],
};
const waitlisted: MemberCardModel = {
  ...card,
  columnKey: "p1",
  domainLevels: [design],
  assignmentDomainIds: ["d2"],
  possibleHire: {
    entries: [{ domainApplicationId: "da1", domainId: "d2", domainName: "UI/UX Design", rank: 1, cycleName: "Fall" }],
    staleDomainIds: [],
  },
};

type CardProps = Parameters<typeof MemberCard>[0];

function mount(extra: Partial<CardProps> = {}, onParentDown = vi.fn()) {
  const onOpenBid = vi.fn();
  const view = renderDom(
    <div onMouseDown={onParentDown} onTouchStart={onParentDown}>
      <MemberCard
        card={card}
        projectNames={{ p1: "Atlas", p2: "Beacon" }}
        onOpenBid={onOpenBid}
        canManage
        dragHandleProps={{}}
        isDragging={false}
        {...extra}
      />
    </div>,
  );
  return { ...view, onOpenBid, onParentDown };
}

function mountEditable(extra: Partial<CardProps> = {}) {
  const spies = {
    onChangeDomainLevel: vi.fn(),
    onAddDomain: vi.fn(),
    onToggleAssignmentDomain: vi.fn(),
    onChangeRole: vi.fn(),
  };
  const view = mount({
    card: placed,
    allDomains: [
      { id: "d1", name: "Fullstack Dev" },
      { id: "d2", name: "UI/UX Design" },
      { id: "d3", name: "Data Dev" },
    ],
    isMentor: false,
    ...spies,
    ...extra,
  });
  return { ...view, ...spies };
}

const byLabel = (label: string) => document.body.querySelector<HTMLElement>(`[aria-label="${label}"]`);
const items = () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")];
const item = (text: string) => items().find((el) => el.textContent === text)!;
const openMenu = () => click(byLabel("Actions for Ada Lovelace")!);

describe("MemberCard menu", () => {
  it("opens the bid", () => {
    const { onOpenBid } = mount();
    openMenu();
    expect(onOpenBid).not.toHaveBeenCalled();
    click(item("Open bid"));
    expect(onOpenBid).toHaveBeenCalledTimes(1);
  });

  it("moves the member to the picked column without opening their bid", () => {
    const onMove = vi.fn();
    const { onOpenBid } = mount({
      moveTargets: [
        { key: "p1", label: "Atlas" },
        { key: "p2", label: "Beacon" },
      ],
      onMove,
    });
    openMenu();
    click(item("Move to"));
    click(item("Beacon"));
    expect(onMove).toHaveBeenCalledWith("p2");
    expect(onOpenBid).not.toHaveBeenCalled();
  });

  it("also places the member on a second project", () => {
    const onAlsoPlace = vi.fn();
    mount({ card: placed, alsoPlaceTargets: [{ key: "p2", label: "Beacon" }], onAlsoPlace });
    openMenu();
    click(item("Also place on"));
    click(item("Beacon"));
    expect(onAlsoPlace).toHaveBeenCalledWith("p2");
  });

  it("names what the member is removed from", () => {
    const onRemove = vi.fn();
    mount({ card: placed, onRemove });
    openMenu();
    click(item("Remove from Atlas"));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("offers no remove where there is nothing to remove", () => {
    mount();
    openMenu();
    expect(items().map((el) => el.textContent)).toEqual(["Open bid"]);
  });

  it("is hidden from viewers who cannot manage the board", () => {
    mount({ canManage: false });
    expect(byLabel("Actions for Ada Lovelace")).toBeNull();
  });
});

describe("MemberCard controls", () => {
  it("does not drag the card when a control is pressed", () => {
    const { onParentDown } = mountEditable();
    const trigger = byLabel("Fullstack Dev P2 for Ada Lovelace")!;
    act(() => {
      trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      trigger.dispatchEvent(new Event("touchstart", { bubbles: true }));
    });
    expect(onParentDown).not.toHaveBeenCalled();
  });

  it("shows only the domains the member is placed in, and every domain on Unassigned", () => {
    const { container, rerender } = mountEditable();
    expect(container.textContent).toContain("Fullstack Dev");
    expect(container.textContent).not.toContain("UI/UX Design");
    rerender(
      <MemberCard
        card={{ ...placed, columnKey: "__unassigned__", assignmentDomainIds: [] }}
        projectNames={{}}
        onOpenBid={vi.fn()}
        canManage
        dragHandleProps={{}}
        isDragging={false}
        onChangeDomainLevel={vi.fn()}
        onAddDomain={vi.fn()}
      />,
    );
    expect(container.textContent).toContain("Fullstack Dev");
    expect(container.textContent).toContain("UI/UX Design");
  });

  it("picks the role from a menu that explains both", () => {
    const { onChangeRole } = mountEditable();
    click(byLabel("Role for Ada Lovelace: mentee")!);
    const options = [...document.body.querySelectorAll<HTMLElement>("[role='option']")];
    expect(options.map((o) => o.textContent)).toEqual([
      "MentorGuides a mentee in their domain",
      "MenteePaired with a mentor at finalize",
    ]);
    click(options[0]);
    expect(onChangeRole).toHaveBeenCalledWith(true);
  });

  it("does not save the role the member already has", () => {
    const { onChangeRole } = mountEditable();
    click(byLabel("Role for Ada Lovelace: mentee")!);
    click(document.body.querySelectorAll("[role='option']")[1]);
    expect(onChangeRole).not.toHaveBeenCalled();
  });

  it("shows domains as plain text to read-only viewers", () => {
    const { container } = mountEditable({ canManage: false });
    expect(container.textContent).toContain("Fullstack Dev P2");
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("MemberCard domain and level panel", () => {
  const openPanel = () => click(byLabel("Fullstack Dev P2 for Ada Lovelace")!);
  const levels = (group: string) => [...byLabel(group)!.querySelectorAll<HTMLElement>("[role='radio']")];

  it("marks only the levels above the hired one as promotions", () => {
    mountEditable();
    openPanel();
    const [p1, p2, p3] = levels("Hired level in Fullstack Dev");
    expect(p1.getAttribute("aria-label")).toBe("P1, lower level");
    expect(p1.querySelector("svg")).toBeNull();
    expect(p1.className).not.toContain("text-os-amber");
    expect(p2.getAttribute("aria-label")).toBe("P2, hired level");
    expect(p2.getAttribute("aria-checked")).toBe("true");
    expect(p2.querySelector("svg")).toBeNull();
    expect(p3.getAttribute("aria-label")).toBe("P3, promotion");
    expect(p3.querySelector("svg")).not.toBeNull();
    expect(p3.className).toContain("text-os-amber");
  });

  it("explains the arrow only while a promotion is possible", () => {
    mountEditable({ card: { ...placed, domainLevels: [{ ...fullstack, level: "P3" }] } });
    click(byLabel("Fullstack Dev P3 for Ada Lovelace")!);
    expect(document.body.textContent).not.toContain("An arrow marks a promotion");
  });

  it("reports the picked level, and nothing for the level they already have", () => {
    const { onChangeDomainLevel } = mountEditable();
    openPanel();
    const [, p2, p3] = levels("Hired level in Fullstack Dev");
    click(p2);
    expect(onChangeDomainLevel).not.toHaveBeenCalled();
    click(p3);
    expect(onChangeDomainLevel).toHaveBeenCalledWith("d1", "P3");
  });

  it("does not change a level while arrowing across the choices", () => {
    const { onChangeDomainLevel } = mountEditable();
    openPanel();
    const [, p2, p3] = levels("Hired level in Fullstack Dev");
    act(() => {
      p2.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(document.activeElement).toBe(p3);
    expect(onChangeDomainLevel).not.toHaveBeenCalled();
  });

  it("ticks the domains they are placed in and toggles another", () => {
    const { onToggleAssignmentDomain } = mountEditable();
    openPanel();
    const boxes = [...document.body.querySelectorAll<HTMLInputElement>("input[type='checkbox']")];
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    click(boxes[1]);
    expect(onToggleAssignmentDomain).toHaveBeenCalledWith("d2");
  });

  it("leaves placement out on Unassigned", () => {
    mountEditable({
      card: { ...placed, columnKey: "__unassigned__", assignmentDomainIds: [] },
      onToggleAssignmentDomain: undefined,
    });
    openPanel();
    expect(document.body.querySelector("input[type='checkbox']")).toBeNull();
  });

  it("adds a domain they don't have, at the picked level", () => {
    const { onAddDomain } = mountEditable();
    openPanel();
    click([...document.body.querySelectorAll("button")].find((b) => b.textContent === "Add a domain")!);
    expect(byLabel("Add UI/UX Design at")).toBeNull();
    expect(document.activeElement).toBe(levels("Add Data Dev at")[0]);
    click(levels("Add Data Dev at")[1]);
    expect(onAddDomain).toHaveBeenCalledWith("d3", "P2");
  });

  it("starts from the domain list for someone with no domains", () => {
    mountEditable({ card: { ...placed, domainLevels: [], assignmentDomainIds: [] } });
    click(byLabel("Add a domain for Ada Lovelace")!);
    expect(levels("Add Data Dev at")).toHaveLength(3);
  });
});

describe("MemberCard states", () => {
  it("lists ranked picks and tags an unresolved bid and a hand-added member", () => {
    const { container } = mount({
      card: { ...card, unresolvedBid: true, manuallyAdded: true, topPreferences: [{ projectId: "p2", rank: 1 }] },
    });
    expect(container.textContent).toContain("Bid unresolved");
    expect(container.textContent).toContain("Added by hand");
    expect(container.querySelector("ol")!.textContent).toBe("1Beacon");
  });

  it("accepts a placed possible hire and links their application", () => {
    const onAccept = vi.fn();
    const { container, onOpenBid } = mount({ card: waitlisted, onAccept });
    expect(container.textContent).toContain("Possible hire, #1 on the waitlist");
    expect(container.textContent).toContain("UI/UX Design P1");
    click([...container.querySelectorAll("button")].find((b) => b.textContent === "Accept")!);
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onOpenBid).not.toHaveBeenCalled();
    openMenu();
    expect(item("Open application").getAttribute("href")).toBe("/hiring/applications/da1");
  });

  it("says to remove a possible hire who left the waitlist, with no Accept", () => {
    const { container } = mount({
      card: { ...waitlisted, possibleHire: { ...waitlisted.possibleHire!, staleDomainIds: ["d2"] } },
    });
    expect(container.textContent).toContain("No longer on the UI/UX Design waitlist. Remove to finalize.");
    expect(container.textContent).not.toContain("Accept");
  });

  it("gives an external mentor a remove action and no bid", () => {
    const { container, onOpenBid } = mount({
      card: { ...placed, isExternalMentor: true, externalMentorId: "e1" },
      onRemove: vi.fn(),
    });
    expect(container.textContent).toContain("External mentor");
    openMenu();
    expect(items().map((el) => el.textContent)).toEqual(["Remove from Atlas"]);
    expect(onOpenBid).not.toHaveBeenCalled();
  });
});

describe("MemberCard mentor line", () => {
  it("says who mentors a placed member, and never on a possible hire", () => {
    expect(mount({ card: placed, mentorLine: "Mentored by Grace" }).container.textContent).toContain("Mentored by Grace");
    expect(mount({ card: waitlisted, mentorLine: "Mentored by Grace" }).container.textContent).not.toContain("Mentored by");
  });
});

import { describe, expect, it } from "vitest";
import {
  filterPast,
  groupPastByTerm,
  itemSecondLine,
  meetingWhen,
  membersChipLabel,
  NO_PAST_FILTERS,
  pastMembersLabel,
  pastRowLine,
  spaceHref,
  spaceInfoCard,
  spaceSubtitle,
  tileColor,
  tileLetter,
  whoCanSeeLabel,
  type PastSpace,
} from "../space-ui";
import { formatSize } from "~/components/drive/browser-items";

const aud = (over: Record<string, unknown>) => ({ kind: "project", label: "Project team · lab can view", ...over }) as never;

describe("tiles", () => {
  it("picks the same fill for the same id and spreads ids across fills", () => {
    expect(tileColor("proj-1")).toBe(tileColor("proj-1"));
    expect(new Set(Array.from({ length: 40 }, (_, i) => tileColor(`p${i}`))).size).toBeGreaterThan(5);
  });

  it("uses only role tokens, never a hex or raw palette color", () => {
    expect(tileColor("x")).toMatch(/^bg-\[var\(--os-role-[a-z]+-fill\)\] text-\[var\(--os-role-[a-z]+-ink\)\]$/);
  });

  it("takes the first letter, uppercased", () => {
    expect(tileLetter("bike share")).toBe("B");
    expect(tileLetter("  ")).toBe("?");
  });
});

describe("space header facts", () => {
  it("lists only the facts that exist", () => {
    expect(spaceSubtitle({ kind: "project", startTerm: "26F", partnerName: "Hanover Parks" })).toBe("Project space · started 26F · partner Hanover Parks");
    expect(spaceSubtitle({ kind: "project", startTerm: "26F", partnerName: null })).toBe("Project space · started 26F");
    expect(spaceSubtitle({ kind: "project", startTerm: null, partnerName: null })).toBe("Project space");
    expect(spaceSubtitle({ kind: "course", startTerm: "26S", partnerName: null })).toBe("Course space · started 26S");
  });

  it("gives My Drive, Lab and Core their own lines", () => {
    expect(spaceSubtitle({ kind: "mine", startTerm: null, partnerName: null })).toBe("Only you");
    expect(spaceSubtitle({ kind: "lab", startTerm: null, partnerName: null })).toBe("Everyone in the lab");
    expect(spaceSubtitle({ kind: "core", startTerm: null, partnerName: null })).toBe("Core and Admin");
  });

  it("words the members chip per kind and has none for My Drive or Lab", () => {
    expect(membersChipLabel("project", 6)).toBe("Project team · 6");
    expect(membersChipLabel("course", 18)).toBe("Course members · 18");
    expect(membersChipLabel("core", 9)).toBe("Core · 9");
    expect(membersChipLabel("mine", 1)).toBeNull();
    expect(membersChipLabel("lab", 1)).toBeNull();
  });
});

describe("info card", () => {
  it("says what a project space is, in the approved wording", () => {
    expect(spaceInfoCard("project", "Bike Share")).toBe(
      "This space belongs to the Bike Share project. Everyone on the project team can see what's in it, and people who join the team get access automatically. When the project ends, the space moves to Past and becomes read-only.",
    );
  });

  it("uses course wording for a course", () => {
    const copy = spaceInfoCard("course", "Intro to Design")!;
    expect(copy).toContain("course");
    expect(copy).toContain("Everyone in the course");
    expect(copy).not.toContain("project");
  });

  it("has no card for My Drive, Lab or Core, and no em dashes", () => {
    for (const kind of ["mine", "lab", "core"] as const) expect(spaceInfoCard(kind, "x")).toBeNull();
    expect(spaceInfoCard("project", "x")).not.toContain("—");
  });
});

describe("who can see it", () => {
  it("names the project team, and partners when shared with them", () => {
    expect(whoCanSeeLabel(aud({}), "project")).toEqual({ text: "Project team", limited: false });
    expect(whoCanSeeLabel(aud({}), "project", { partnerVisible: true })).toEqual({ text: "Project team + partners", limited: false });
  });

  it("marks a limited folder as limited, with who it names", () => {
    expect(whoCanSeeLabel(aud({ kind: "people", limitedCount: 3 }), "project")).toEqual({ text: "Limited · 3 people", limited: true });
    expect(whoCanSeeLabel(aud({ kind: "people", limitedCount: 1 }), "project").text).toBe("Limited · 1 person");
  });

  it("says Only you in My Drive and for a private item the viewer made", () => {
    expect(whoCanSeeLabel(aud({ kind: "private", label: "Only you" }), "mine").text).toBe("Only you");
    expect(whoCanSeeLabel(aud({ kind: "private", label: "Owner only" }), "lab").text).toBe("Owner only");
    expect(whoCanSeeLabel(undefined, "mine").text).toBe("Only you");
  });

  it("falls back to the space's own audience", () => {
    expect(whoCanSeeLabel(undefined, "course").text).toBe("Course members");
    expect(whoCanSeeLabel(undefined, "core").text).toBe("Core and Admin");
    expect(whoCanSeeLabel(aud({ kind: "lab", label: "Everyone in the lab" }), "lab").text).toBe("Everyone in the lab");
  });

  it("shows a general-access link as it is", () => {
    expect(whoCanSeeLabel(aud({ kind: "public", label: "Anyone with the link" }), "project").text).toBe("Anyone with the link");
  });
});

describe("item second line", () => {
  it("counts a folder's items, sizes a file, and names the rest", () => {
    expect(itemSecondLine({ type: "folder", itemCount: 7 }, formatSize)).toBe("Folder · 7 items");
    expect(itemSecondLine({ type: "folder", itemCount: 1 }, formatSize)).toBe("Folder · 1 item");
    expect(itemSecondLine({ type: "file", sizeBytes: 214 * 1024 * 1024 }, formatSize)).toBe("File · 214 MB");
    expect(itemSecondLine({ type: "doc" }, formatSize)).toBe("Document");
    expect(itemSecondLine({ type: "doc", isWhiteboard: true }, formatSize)).toBe("Whiteboard");
  });
});

describe("itemSecondLine for a project or course row", () => {
  const formatSize = () => "";
  const row = { type: "folder", system: true, parentFolderId: null, itemCount: 14 };
  it("names a project or course instead of a folder", () => {
    expect(itemSecondLine(row, formatSize, "project")).toBe("Project · 14 items");
    expect(itemSecondLine({ ...row, itemCount: 1 }, formatSize, "course")).toBe("Course · 1 item");
  });
  it("keeps Folder for real folders, nested system folders and other spaces", () => {
    expect(itemSecondLine({ ...row, system: false }, formatSize, "project")).toBe("Folder · 14 items");
    expect(itemSecondLine({ ...row, parentFolderId: "mine1" }, formatSize, "project")).toBe("Folder · 14 items");
    expect(itemSecondLine(row, formatSize, "lab")).toBe("Folder · 14 items");
    expect(itemSecondLine(row, formatSize)).toBe("Folder · 14 items");
  });
});

describe("meetingWhen", () => {
  const now = new Date("2026-12-07T10:00:00");
  it("flags a meeting today so it can take the accent", () => {
    expect(meetingWhen(new Date("2026-12-07T14:00:00"), now)).toEqual({ text: "Today, 2:00 PM", today: true });
  });
  it("says Tomorrow, then the weekday", () => {
    expect(meetingWhen(new Date("2026-12-08T09:30:00"), now)).toEqual({ text: "Tomorrow, 9:30 AM", today: false });
    expect(meetingWhen(new Date("2026-12-10T09:30:00"), now).text).toBe("Thu, 9:30 AM");
  });
});

const past = (over: Partial<PastSpace>): PastSpace => ({
  id: "p",
  kind: "project",
  name: "Alpha",
  iconEmoji: null,
  endedTerm: "26S",
  endedSortKey: 262,
  mine: true,
  members: 7,
  items: 42,
  scope: "projects",
  ...over,
});

describe("Past", () => {
  const spaces = [
    past({ id: "a", name: "Zeta", endedTerm: "26S", endedSortKey: 262 }),
    past({ id: "b", name: "Alpha", endedTerm: "26S", endedSortKey: 262, kind: "course", mine: false }),
    past({ id: "c", name: "Old", endedTerm: "25F", endedSortKey: 254 }),
    past({ id: "d", name: "Undated", endedTerm: null, endedSortKey: 0 }),
  ];

  it("groups by the term each ended in, newest first, names sorted inside, undated last", () => {
    const groups = groupPastByTerm(spaces);
    expect(groups.map((g) => g.term)).toEqual(["26S", "25F", null]);
    expect(groups[0].spaces.map((s) => s.name)).toEqual(["Alpha", "Zeta"]);
  });

  it("filters by term, by project or course, and to only mine", () => {
    expect(filterPast(spaces, { ...NO_PAST_FILTERS, term: "25F" }).map((s) => s.id)).toEqual(["c"]);
    expect(filterPast(spaces, { ...NO_PAST_FILTERS, kind: "course" }).map((s) => s.id)).toEqual(["b"]);
    expect(filterPast(spaces, { ...NO_PAST_FILTERS, onlyMine: true }).map((s) => s.id)).toEqual(["a", "c", "d"]);
    expect(filterPast(spaces, NO_PAST_FILTERS)).toHaveLength(4);
  });

  it("words each row from what is known about it", () => {
    expect(pastRowLine(past({}))).toBe("Project · you were on the team · 42 items");
    expect(pastRowLine(past({ kind: "course", items: 1 }))).toBe("Course · you took this course · 1 item");
    expect(pastRowLine(past({ mine: false }))).toBe("Project · 42 items");
    expect(pastMembersLabel(past({}))).toBe("Project team · 7");
    expect(pastMembersLabel(past({ kind: "course", members: 18 }))).toBe("Course members · 18");
  });
});

describe("spaceHref", () => {
  it("builds a deep link to a space and folder", () => {
    expect(spaceHref("projects", "p1", { term: "all" })).toBe("/drive?scope=projects&folder=p1&term=all");
    expect(spaceHref("past", null)).toBe("/drive?scope=past");
  });
});

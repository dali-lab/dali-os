import { beforeEach, describe, expect, it, vi } from "vitest";
import { applicationRows, waitingOnYou, type HomeCycle } from "../portal-home";

const CLOSE = "2027-01-25T04:59:00Z";
const cycle = (over: Partial<HomeCycle> = {}): HomeCycle => ({
  id: "c1",
  name: "Winter 2027",
  open: true,
  closeDate: CLOSE,
  someCloseEarlier: false,
  applicationStatus: "Submitted",
  domains: [],
  applyHref: "/portal/apply/c1",
  trackHref: "/portal/hiring?cycle=c1",
  ...over,
});
const d = (name: string, status: string, over = {}) => ({ id: name, name, status, open: true, closeDate: CLOSE, ...over });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-25T17:00:00Z"), toFake: ["Date"] });
  return () => void vi.useRealTimers();
});

describe("waitingOnYou", () => {
  it("asks for an interview time, the unfinished domain, then coursework", () => {
    const items = waitingOnYou(
      [cycle({ domains: [d("Engineering", "InvitedToInterview"), d("Design", "ApplicationOpen")] })],
      [{ id: "o1", title: "Intro to React", openAssignments: 2 }, { id: "o2", title: "Done", openAssignments: 0 }],
    );
    expect(items.map((i) => [i.title, i.detail, i.action.href])).toEqual([
      ["Pick a time for your Engineering interview", "Winter 2027 application", "/portal/hiring?cycle=c1"],
      ["Finish your Winter 2027 application", "Design is not submitted yet. Closes Sun, Jan 24, 11:59 PM ET.", "/portal/apply/c1"],
      ["2 open assignments", "Intro to React", "/portal/education/o1"],
    ]);
  });

  it("uses the soonest close date of the unfinished domains", () => {
    const [item] = waitingOnYou(
      [cycle({ applicationStatus: "Draft", domains: [d("Design", "ApplicationOpen"), d("Product", "ApplicationOpen", { closeDate: "2027-01-10T04:59:00Z" })] })],
      [],
    );
    expect(item.detail).toBe("Design and Product are not submitted yet. Closes Sat, Jan 9, 11:59 PM ET.");
  });

  it("asks a draft with no domain to pick one", () => {
    expect(waitingOnYou([cycle({ applicationStatus: "Draft" })], [])[0].detail).toMatch(/^Pick a domain, then submit\./);
  });

  it("sends a draft whose picks have all closed back to the form", () => {
    const closed = (over = {}) =>
      waitingOnYou([cycle({ applicationStatus: "Draft", domains: [d("Design", "ApplicationOpen", { open: false, ...over })] })], [])[0];
    expect(closed().action.href).toBe("/portal/apply/c1");
    expect(closed().detail).toMatch(/^Add an open domain, then submit\./);
    expect(closed({ sent: true }).detail).toMatch(/^Submit it again to send it back into review\./);
  });

  it.each([
    ["sent", cycle({ domains: [d("Design", "Pending")] })],
    ["withdrawn", cycle({ applicationStatus: "Withdrawn", domains: [d("Design", "InvitedToInterview")] })],
    ["never started", cycle({ applicationStatus: null })],
    ["closed", cycle({ open: false, applicationStatus: "Draft", domains: [d("Design", "ApplicationOpen", { open: false })] })],
    ["closed for that domain", cycle({ domains: [d("Design", "ApplicationOpen", { open: false })] })],
  ])("has nothing for an application that is %s", (_, c) => {
    expect(waitingOnYou([c], [])).toEqual([]);
  });
});

describe("applicationRows", () => {
  it("gives each domain its own status in the applicant's words", () => {
    const rows = applicationRows([cycle({ domains: [d("Engineering", "Pending"), d("Design", "ApplicationOpen")] })]);
    expect(rows.map((r) => [r.detail, r.status?.label, r.href])).toEqual([
      ["Engineering", "Submitted", "/portal/hiring?cycle=c1"],
      ["Design", "Not submitted", "/portal/hiring?cycle=c1"],
    ]);
  });

  it("sends a draft back to the form while open and to its status once closed", () => {
    const draft = { applicationStatus: "Draft", domains: [d("Design", "ApplicationOpen")] };
    expect(applicationRows([cycle(draft)])[0].href).toBe("/portal/apply/c1");
    expect(applicationRows([cycle({ ...draft, open: false })])[0].href).toBe("/portal/hiring?cycle=c1");
  });

  it("offers a cycle not started only while it is open", () => {
    const [open] = applicationRows([cycle({ applicationStatus: null, someCloseEarlier: true })]);
    expect(open).toMatchObject({ apply: true, href: "/portal/apply/c1" });
    expect(open.detail).toBe("Applications are open. Closes Sun, Jan 24, 11:59 PM ET. Some domains close earlier.");
    const [closed] = applicationRows([cycle({ applicationStatus: null, open: false })]);
    expect(closed).toMatchObject({ apply: false, href: null, detail: "Applications are closed." });
  });

  it("still lists an application with no domain", () => {
    expect(applicationRows([cycle({ applicationStatus: "Withdrawn" })])[0]).toMatchObject({ detail: "No domain picked", status: { label: "Withdrawn" } });
  });
});

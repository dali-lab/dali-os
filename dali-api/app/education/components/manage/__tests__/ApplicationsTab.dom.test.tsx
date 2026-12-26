// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { typeInto } from "~/test-utils/render";
import { ApplicationsTab, ordinal, type ReviewApplication } from "../ApplicationsTab";
import { answer, button, find, mountCourse, press, text } from "./fixtures";

const application = (id: string, firstName: string, status: string, over: Partial<ReviewApplication> = {}): ReviewApplication => ({
  id,
  status,
  submittedAt: "2027-01-05T15:00:00Z",
  waitlistRank: null,
  applicant: { id: `u-${id}`, firstName, lastName: "Lee", daliEmail: `${id}@dali.test`, dartmouthEmail: null, netId: null },
  formSubmission: null,
  answerRows: [],
  note: null,
  ...over,
});

const list = [
  application("a1", "Ada", "Submitted"),
  application("a2", "Bo", "Submitted", { submittedAt: "2027-01-07T15:00:00Z" }),
  application("w2", "Cy", "Waitlisted", { waitlistRank: 2 }),
  application("w1", "Di", "Waitlisted", { waitlistRank: 1 }),
  application("r1", "Ed", "Rejected"),
];

const tab = (applications = list, hasCertificates = true, seatsLeft = 5) => (
  <ApplicationsTab applications={applications} hasCertificates={hasCertificates} seatsLeft={seatsLeft} />
);
const rows = () => Array.from(document.body.querySelectorAll("tbody tr")).map((r) => r.querySelector("button span")?.textContent);
const panel = () => document.body.querySelector('[aria-label="Application"]');

beforeEach(() => {
  window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
});

describe("ordinal", () => {
  it.each([[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [11, "11th"], [12, "12th"], [21, "21st"], [112, "112th"]])("%i is %s", (n, word) => {
    expect(ordinal(n)).toBe(word);
  });
});

describe("ApplicationsTab", () => {
  it("says what shows up here before anyone applies", async () => {
    await mountCourse(tab([]));
    expect(text()).toContain("No applications yet");
  });

  it("puts what needs a decision first and opens it", async () => {
    await mountCourse(tab());
    expect(rows()).toEqual(["Ada Lee", "Bo Lee", "Di Lee", "Cy Lee", "Ed Lee"]);
    expect(panel()?.textContent).toContain("1 of 5");
    expect(panel()?.textContent).toContain("Ada Lee");
  });

  it("closing the panel leaves only the list", async () => {
    await mountCourse(tab());
    await press(button("Close"));
    expect(panel()).toBeNull();
    expect(rows()).toHaveLength(5);
  });

  it("narrows by status and by search, and clears both", async () => {
    await mountCourse(tab(), { url: "/?tab=applications&status=Rejected" });
    expect(rows()).toEqual(["Ed Lee"]);
    typeInto(document.body.querySelector<HTMLInputElement>('input[placeholder="Search applications"]')!, "ada");
    await press(document.body);
    expect(text()).toContain("No applications match");
  });

  it("filters by the day someone applied", async () => {
    await mountCourse(tab(), { url: "/?from=2027-01-06" });
    expect(rows()).toEqual(["Bo Lee"]);
  });

  it("shows the waitlist in order, with buttons that move a person", async () => {
    const posts = await mountCourse(tab(), { url: "/?status=Waitlisted" });
    expect(rows()).toEqual(["Di Lee", "Cy Lee"]);
    expect(text()).toContain("Changing the order doesn't email anyone");
    expect(button("Move Di Lee up")!.disabled).toBe(true);
    await press(button("Move Cy Lee up"));
    expect(posts).toEqual([{ intent: "move-waitlist-entry", applicationId: "w2", direction: "up" }]);
  });

  it("asks before a decision, and offers only the other two once one is made", async () => {
    const posts = await mountCourse(tab(), { url: "/?status=Rejected" });
    expect(panel()!.querySelector("form button")!.textContent).toBe("Waitlist");
    expect(button("Reject")).toBeUndefined();
    await press(button("Accept"));
    expect(posts).toEqual([]);
    await answer("Accept");
    expect(posts).toEqual([{ intent: "decide-application", applicationId: "r1", status: "Approved" }]);
  });

  it("accepts everyone in review after a confirm", async () => {
    const posts = await mountCourse(tab());
    await press(button("Accept all 2 in review"));
    expect(posts).toEqual([]);
    await answer("Accept");
    expect(posts).toEqual([{ intent: "approve-all-pending" }]);
  });

  it("can't accept everyone when every seat is filled", async () => {
    await mountCourse(tab(list, true, 0));
    expect(button("Accept all 2 in review")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("saves a half-typed note when you go to the next person", async () => {
    const posts = await mountCourse(tab());
    typeInto(panel()!.querySelector("textarea")!, "Great questions");
    await press(button("Next application"));
    expect(panel()?.textContent).toContain("Bo Lee");
    expect(posts).toEqual([{ intent: "save-student-note", applicationId: "a1", feedback: "Great questions", internalNote: "" }]);
  });

  it("mentions the certificate only when the course gives one", async () => {
    await mountCourse(tab());
    expect(panel()?.textContent).toContain("with their certificate");
    document.body.innerHTML = "";
    await mountCourse(tab(list, false));
    expect(panel()?.textContent).not.toMatch(/certificate/i);
    expect(panel()?.textContent).toContain("Student never sees this");
    expect(panel()?.querySelector(".os-tone--warning")?.textContent).toContain("Note for hiring");
  });
});

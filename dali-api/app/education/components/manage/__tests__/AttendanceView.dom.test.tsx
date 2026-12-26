// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionsTab } from "../SessionsTab";
import { button, courseData, find, mountCourse, NOW, press, text } from "./fixtures";

const student = (id: string, name: string, marks: Record<string, string>, attended: number, unmarked = 0) => ({ applicationId: id, name, marks, attended, unmarked });
const students = [student("a1", "Ada Lovelace", { s1: "Present" }, 1), student("a2", "Alan Turing", { s1: "Absent" }, 0)];
const base = courseData();
const matrix = { sessions: base.offering.sessions, students };
const data = (over: Record<string, unknown> = {}, offering = {}) => courseData({ attendanceMatrix: matrix, roster: { session: { id: "s1" } }, ...over }, offering);

const URL_ = "/?tab=sessions&view=attendance";
const row = (name: string) => Array.from(document.body.querySelectorAll("tbody tr")).find((r) => r.textContent?.includes(name))?.textContent ?? "";
const heads = () => Array.from(document.body.querySelectorAll("thead th")).map((th) => th.textContent);
const drawer = () => document.body.querySelector('[role="dialog"]')?.textContent ?? "";

const blank = { done: false, lab: false, quiz: false, labStatus: null };
const modules = [
  { id: "m1", title: "Plan this story", hasLab: false, hasQuiz: true },
  { id: "m2", title: "Sketch it", hasLab: true, hasQuiz: false },
];
const journeyActivity = {
  modules,
  students: [
    { applicationId: "a1", name: "Ada", startedAt: NOW, lastActiveAt: new Date("2027-01-04T15:00:00Z"), done: 1, total: 2, modules: { m1: { ...blank, done: true, quiz: true }, m2: { ...blank, labStatus: "Submitted" } } },
    { applicationId: "a2", name: "Alan", startedAt: null, lastActiveAt: null, done: 0, total: 2, modules: { m1: blank, m2: blank } },
  ],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("Attendance", () => {
  it("shows every student against every session, with how many held sessions they came to", async () => {
    await mountCourse(<SessionsTab data={data()} />, { url: URL_ });
    expect(heads()).toEqual(["Student", "Session 1", "Session 2", "Session 3", "Attended"]);
    expect(row("Ada Lovelace")).toContain("Present");
    expect(row("Ada Lovelace")).toContain("1 of 1");
    expect(row("Alan Turing")).toContain("Absent");
    expect(row("Alan Turing")).toContain("0 of 1");
  });

  it("points out a student who can't miss another session, or can't reach the certificate", async () => {
    await mountCourse(<SessionsTab data={data({}, { type: "Miniseries", completionMinSessions: 2, completionThreshold: 0.8 })} />, { url: URL_ });
    expect(row("Alan Turing")).toContain("Can't miss another");
    expect(row("Ada Lovelace")).not.toContain("Can't miss another");
    document.body.innerHTML = "";
    await mountCourse(<SessionsTab data={data({}, { type: "Miniseries", completionMinSessions: 3, completionThreshold: 0.8 })} />, { url: URL_ });
    expect(row("Alan Turing")).toContain("Not enough sessions left");
    expect(row("Ada Lovelace")).toContain("1 of 1");
    expect(row("Ada Lovelace")).not.toContain("another");
  });

  it.each([
    ["nobody has marked", student("a2", "Alan Turing", {}, 0, 1), false],
    ["they missed", student("a2", "Alan Turing", { s1: "Absent" }, 0), true],
  ])("counts a past session %s against the certificate: %#", async (_n, st, out) => {
    const course = { type: "Miniseries", completionMinSessions: 3, completionThreshold: 0.8 };
    await mountCourse(<SessionsTab data={data({ attendanceMatrix: { ...matrix, students: [st] } }, course)} />, { url: URL_ });
    expect(row("Alan Turing").includes("Not enough sessions left")).toBe(out);
    expect(row("Alan Turing")).not.toContain("Can't miss another");
    await press(button("Alan Turing"));
    expect(drawer().includes("Not enough sessions left")).toBe(out);
  });

  it("explains itself before there are students or sessions", async () => {
    await mountCourse(<SessionsTab data={courseData()} />, { url: URL_ });
    expect(text()).toContain("Nobody is enrolled yet");
    document.body.innerHTML = "";
    await mountCourse(<SessionsTab data={courseData({}, { sessions: [] })} />, { url: URL_ });
    expect(text()).toContain("No sessions yet");
  });

  it("takes attendance for one session, and can mark everyone present at once", async () => {
    const posts = await mountCourse(<SessionsTab data={data()} />, { url: URL_ });
    await press(button("Take attendance"));
    await press(button("Mark all present"));
    await press(button("Save attendance"));
    expect(posts).toEqual([{ intent: "save-attendance", sessionId: "s1", "mark-a1": "Present", "mark-a2": "Present" }]);
    expect(button("Save attendance")).toBeUndefined();
  });

  it("shows the new session's own marks when the session changes under an open list", async () => {
    const two = [student("a1", "Ada Lovelace", { s1: "Present", s2: "Absent" }, 1)];
    function Reloading() {
      const [id, setId] = useState("s1");
      return (
        <>
          <button type="button" onClick={() => setId("s2")}>Reload lands</button>
          <SessionsTab data={data({ attendanceMatrix: { ...matrix, students: two }, roster: { session: { id } } })} />
        </>
      );
    }
    const posts = await mountCourse(<Reloading />, { url: URL_ });
    await press(button("Take attendance"));
    await press(button("Reload lands"));
    await press(button("Save attendance"));
    expect(posts).toEqual([{ intent: "save-attendance", sessionId: "s2", "mark-a1": "Absent" }]);
  });

  it("keeps the marks and says why when attendance is refused", async () => {
    await mountCourse(<SessionsTab data={data()} />, { url: URL_, reply: { error: "Attendance is locked" } });
    await press(button("Take attendance"));
    await press(button("Mark all present"));
    await press(button("Save attendance"));
    expect(text()).toContain("Attendance is locked");
    expect(document.body.querySelector<HTMLInputElement>('input[name="mark-a2"]:checked, input[type="hidden"][name="mark-a2"]')?.value).toBe("Present");
  });

  it("can't open self check-in once the session has ended", async () => {
    const posts = await mountCourse(<SessionsTab data={data({ sessionCheckIn: { sessionId: "s1", open: false, ended: true } })} />, { url: URL_ });
    expect(button("Open self check-in")!.getAttribute("aria-disabled")).toBe("true");
    await press(button("Open self check-in"));
    expect(posts).toEqual([]);
  });

  it("counts a student's journey against the version they are on", async () => {
    const students = [{ ...journeyActivity.students[0], done: 3, total: 3 }];
    await mountCourse(<SessionsTab data={data({ journeyActivity: { modules, students } })} />, { url: URL_ });
    expect(row("Ada Lovelace")).toMatch(/3 of 3$/);
    expect(row("Alan Turing")).toMatch(/0 of 2$/);
    await press(button("Ada Lovelace"));
    expect(drawer()).toContain("3 of 3 done");
  });

  it("opens and closes self check-in", async () => {
    const posts = await mountCourse(<SessionsTab data={data({ sessionCheckIn: { sessionId: "s1", open: false } })} />, { url: URL_ });
    await press(button("Open self check-in"));
    expect(posts).toEqual([{ intent: "set-session-check-in", sessionId: "s1", open: "true" }]);
  });

  it("shows the code and its link while check-in is open", async () => {
    const sessionCheckIn = { sessionId: "s1", open: true, checkInQrSvg: "<svg></svg>", checkInUrl: "https://x.test/c" };
    await mountCourse(<SessionsTab data={data({ sessionCheckIn })} />, { url: URL_ });
    expect(button("Close self check-in")).toBeTruthy();
    expect(find("a", "https://x.test/c")).toBeTruthy();
  });

  it("counts journey modules in the table and spells each out for one student", async () => {
    await mountCourse(<SessionsTab data={data({ journeyActivity })} />, { url: URL_ });
    expect(heads().at(-1)).toBe("Journey");
    expect(row("Ada Lovelace")).toMatch(/1 of 2$/);
    await press(button("Ada Lovelace"));
    expect(drawer()).toContain("1 of 2 done");
    expect(drawer()).toContain("Quiz passed");
    expect(drawer()).toContain("Lab waiting for review");
    expect(drawer()).toContain("Jan 4");
  });

  it("says when a student has not started the journey", async () => {
    await mountCourse(<SessionsTab data={data({ journeyActivity })} />, { url: URL_ });
    await press(button("Alan Turing"));
    expect(drawer()).toContain("Last active in the journeyNot started");
  });

  it("shows what a student handed in, their score, and work that needs a new grade", async () => {
    await mountCourse(
      <SessionsTab
        data={data({
          assignmentsForPerformance: [{ id: "w1", title: "Sketch", points: 10 }, { id: "w2", title: "Essay", points: null }],
          performanceByApp: { a1: { w1: { grade: null, score: 9, needsRegrade: true } } },
        })}
      />,
      { url: URL_ },
    );
    expect(row("Ada Lovelace")).toContain("Needs a new grade, 1 of 2");
    await press(button("Ada Lovelace"));
    expect(drawer()).toContain("9/10");
    expect(drawer()).toContain("Not handed in");
  });

  it("says how far a student is from the certificate", async () => {
    await mountCourse(<SessionsTab data={data({ completionByApp: { a1: false } })} />, { url: URL_ });
    await press(button("Ada Lovelace"));
    expect(drawer()).toContain("CertificateNeeds 2 more");
  });

  it("says nothing about a certificate for a workshop", async () => {
    await mountCourse(<SessionsTab data={data({}, { type: "Workshop" })} />, { url: URL_ });
    await press(button("Ada Lovelace"));
    expect(drawer()).not.toContain("Certificate");
  });
});

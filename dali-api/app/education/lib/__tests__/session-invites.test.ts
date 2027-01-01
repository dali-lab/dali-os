import { describe, expect, it } from "vitest";
import { inviteEvent, inviteSignature, inviteStatus, planSessionInvite, type InviteSession } from "../session-invites";

const NOW = new Date("2027-01-10T12:00:00Z");
const offering = { title: "UI/UX", url: "https://os.example/education/o1" };

const session = (over: Partial<InviteSession> = {}): InviteSession => ({
  sequence: 3,
  title: "Prototyping",
  datetime: new Date("2027-01-13T23:30:00Z"),
  endsAt: new Date("2027-01-14T01:00:00Z"),
  location: " Sudikoff 007 ",
  notes: "Bring a laptop",
  inviteEventId: null,
  inviteSignature: null,
  ...over,
});

const plan = (s: InviteSession, attendees = ["b@x.edu", "A@x.edu"], live = true) =>
  planSessionInvite({ session: s, live, offering, attendees, now: NOW });

describe("inviteEvent", () => {
  it("names the course and session, links the course page, and normalizes guests", () => {
    expect(inviteEvent(offering, session(), ["b@x.edu", " A@x.edu", "a@x.edu", ""])).toEqual({
      summary: "UI/UX: 3. Prototyping",
      description: "Bring a laptop\n\nCourse page: https://os.example/education/o1",
      location: "Sudikoff 007",
      startIso: "2027-01-13T23:30:00.000Z",
      endIso: "2027-01-14T01:00:00.000Z",
      attendees: ["a@x.edu", "b@x.edu"],
    });
  });

  it("falls back to Session N", () => {
    const e = inviteEvent(offering, session({ title: null, notes: null, location: null }), []);
    expect(e.summary).toBe("UI/UX: Session 3");
    expect(e.description).toBe("Course page: https://os.example/education/o1");
    expect(e.location).toBe("");
  });
});

describe("planSessionInvite", () => {
  it("creates an event for an upcoming session with approved students", () => {
    const p = plan(session());
    expect(p.kind).toBe("create");
    if (p.kind === "create") expect(p.signature).toBe(inviteSignature(p.event));
  });

  it("does nothing while no one is approved yet", () => {
    expect(plan(session(), [])).toEqual({ kind: "skip" });
  });

  it("skips an event that already matches", () => {
    const created = plan(session());
    if (created.kind !== "create") throw new Error("expected create");
    expect(plan(session({ inviteEventId: "ev1", inviteSignature: created.signature }))).toEqual({ kind: "skip" });
  });

  it("patches when a student is added or the session moves", () => {
    const created = plan(session());
    if (created.kind !== "create") throw new Error("expected create");
    const existing = session({ inviteEventId: "ev1", inviteSignature: created.signature });
    const added = plan(existing, ["a@x.edu", "b@x.edu", "c@x.edu"]);
    expect(added).toMatchObject({ kind: "patch", eventId: "ev1" });
    if (added.kind === "patch") expect(added.event.attendees).toEqual(["a@x.edu", "b@x.edu", "c@x.edu"]);
    expect(plan({ ...existing, datetime: new Date("2027-01-13T22:30:00Z") })).toMatchObject({ kind: "patch" });
  });

  it("patches the room when a booked EMS room replaces the location", () => {
    const created = plan(session());
    if (created.kind !== "create") throw new Error("expected create");
    const moved = plan(session({ inviteEventId: "ev1", inviteSignature: created.signature, location: "ECSC B12 Conference Room" }));
    expect(moved).toMatchObject({ kind: "patch", eventId: "ev1", event: { location: "ECSC B12 Conference Room" } });
  });

  it("cancels the event when the course is unpublished or every student leaves", () => {
    const existing = session({ inviteEventId: "ev1", inviteSignature: "x" });
    expect(plan(existing, ["a@x.edu"], false)).toEqual({ kind: "delete", eventId: "ev1" });
    expect(plan(existing, [])).toEqual({ kind: "delete", eventId: "ev1" });
    expect(plan(session(), ["a@x.edu"], false)).toEqual({ kind: "skip" });
  });

  it("leaves sessions that already ended alone", () => {
    const past = session({
      datetime: new Date("2027-01-09T10:00:00Z"),
      endsAt: new Date("2027-01-09T11:00:00Z"),
      inviteEventId: "ev1",
    });
    expect(plan(past, [], false)).toEqual({ kind: "skip" });
    expect(plan({ ...past, inviteEventId: null })).toEqual({ kind: "skip" });
  });
});

describe("inviteStatus", () => {
  const sent = (emails: string[], over: Partial<InviteSession> = {}) => {
    const s = session(over);
    return { ...s, inviteSignature: inviteSignature(inviteEvent(offering, s, emails)) };
  };

  it("counts students missing from any upcoming session's invite", () => {
    const sessions = [
      sent(["a@x.edu", "b@x.edu"]),
      sent(["a@x.edu"], { datetime: new Date("2027-01-20T23:30:00Z"), endsAt: new Date("2027-01-21T01:00:00Z") }),
    ];
    expect(inviteStatus(sessions, ["a@x.edu", "b@x.edu", "c@x.edu"], NOW)).toEqual({ upcoming: 2, students: 3, notInvited: 2 });
  });

  it("matches emails without regard to case or spaces, and counts each student once", () => {
    expect(inviteStatus([sent(["a@x.edu"])], [" A@x.edu ", "a@x.edu"], NOW)).toEqual({ upcoming: 1, students: 1, notInvited: 0 });
  });

  it("ignores sessions that are over", () => {
    const past = session({ datetime: new Date("2027-01-01T23:30:00Z"), endsAt: new Date("2027-01-02T01:00:00Z") });
    expect(inviteStatus([past], ["a@x.edu"], NOW)).toEqual({ upcoming: 0, students: 1, notInvited: 0 });
  });

  it("treats a session with no invite, or an unreadable one, as inviting nobody", () => {
    expect(inviteStatus([session(), session({ inviteSignature: "old" })], ["a@x.edu"], NOW)).toEqual({ upcoming: 2, students: 1, notInvited: 1 });
  });
});

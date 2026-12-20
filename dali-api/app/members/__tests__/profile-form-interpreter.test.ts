import { describe, it, expect } from "vitest";
import { interpretProfileForm, profileFieldTaken } from "~/members/lib/profile-form-interpreter";

describe("profileFieldTaken", () => {
  it("names the personal email or NetID another account already holds", () => {
    expect(profileFieldTaken({ code: "P2002", meta: { target: ["personalEmail"] } })).toMatch(/personal email/);
    expect(profileFieldTaken({ code: "P2002", meta: { target: "User_netId_key" } })).toMatch(/NetID/);
  });

  it("returns null for any other error", () => {
    expect(profileFieldTaken({ code: "P2002", meta: { target: ["handle"] } })).toBeNull();
    expect(profileFieldTaken(new Error("boom"))).toBeNull();
  });
});

describe("interpretProfileForm", () => {
  it("maps known profile keys onto User fields", () => {
    const res = interpretProfileForm({
      "profile.pronouns": "they/them",
      "profile.major": "Computer Science",
      "profile.hometown": "Hanover, NH",
      "profile.githubUsername": "octocat",
      "profile.linkedinUrl": "https://linkedin.com/in/ada-l",
      "profile.photoUrl": "https://x.dev/me.jpg",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({
      pronouns: "they/them",
      major: "Computer Science",
      majors: ["Computer Science"],
      hometown: "Hanover, NH",
      githubUsername: "octocat",
      linkedinUrl: "https://www.linkedin.com/in/ada-l/",
      photoUrl: "https://x.dev/me.jpg",
    });
  });

  it("ignores profile.personalSite (field removed)", () => {
    const res = interpretProfileForm({
      "profile.major": "Math",
      "profile.personalSite": "https://x.dev",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({ major: "Math", majors: ["Math"] });
  });

  it("parses a valid class year", () => {
    const res = interpretProfileForm({ "profile.classYear": "2027" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({ classYear: 2027 });
  });

  it("rejects a non-4-digit class year", () => {
    const res = interpretProfileForm({ "profile.classYear": "27" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/4-digit/);
  });

  it("skips blank answers so existing fields aren't wiped", () => {
    const res = interpretProfileForm({
      "profile.pronouns": "   ",
      "profile.major": "",
      "profile.hometown": "Boston",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({ hometown: "Boston" });
  });

  it("ignores unknown keys", () => {
    const res = interpretProfileForm({
      "profile.major": "Math",
      "q-random": "whatever",
      somethingElse: "x",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({ major: "Math", majors: ["Math"] });
  });

  it("returns an empty update for no relevant answers", () => {
    const res = interpretProfileForm({ "q-1": "a", "q-2": "b" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({});
  });

  it("maps the new onboarding profile fields, the legacy collegeId key onto a lowercased netId", () => {
    const res = interpretProfileForm({
      "profile.nameOnFile": "Jonathan Doe",
      "profile.collegeId": "F00ABCD",
      "profile.phoneNumber": "+1 555 010 1234",
      "profile.ethnicity": "Asian",
      "profile.dietaryRestrictions": "Vegetarian",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({
      nameOnFile: "Jonathan Doe",
      netId: "f00abcd",
      phoneNumber: "+1 555 010 1234",
      ethnicity: "Asian",
      dietaryRestrictions: "Vegetarian",
    });
  });

  it("parses a valid birthday into a UTC-midnight Date", () => {
    const res = interpretProfileForm({ "profile.birthday": "2004-09-15" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update.birthday).toBeInstanceOf(Date);
    expect(res.update.birthday?.toISOString()).toBe("2004-09-15T00:00:00.000Z");
  });

  it("rejects a malformed birthday", () => {
    const res = interpretProfileForm({ "profile.birthday": "Sept 15 2004" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/valid date/);
  });

  it("rejects an impossible birthday date", () => {
    const res = interpretProfileForm({ "profile.birthday": "2004-13-40" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/valid date/);
  });

  it("rejects an impossible-but-shaped birthday (Feb 31)", () => {
    const res = interpretProfileForm({ "profile.birthday": "2004-02-31" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toMatch(/valid date/);
  });

  it("skips a blank birthday without error", () => {
    const res = interpretProfileForm({ "profile.birthday": "", "profile.major": "CS" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.update).toEqual({ major: "CS", majors: ["CS"] });
  });
  const NOW = new Date("2026-12-18T12:00:00Z");

  it("normalizes a pasted GitHub profile link or @handle to the bare username", () => {
    for (const answer of ["https://github.com/octo-cat/", "github.com/octo-cat", "@octo-cat"]) {
      expect(interpretProfileForm({ "profile.githubUsername": answer })).toEqual({
        ok: true,
        update: { githubUsername: "octo-cat" },
      });
    }
  });

  it("rejects a GitHub username GitHub itself wouldn't allow", () => {
    for (const answer of ["Ahmed Al Sunbati", "-octocat", "octo--cat", "a".repeat(40), "octo_cat"]) {
      const res = interpretProfileForm({ "profile.githubUsername": answer });
      expect(res).toEqual({ ok: false, error: expect.stringMatching(/GitHub username/) });
    }
  });

  it("stores a lowercased personal email", () => {
    expect(interpretProfileForm({ "profile.personalEmail": " Ada@Gmail.com " })).toEqual({
      ok: true,
      update: { personalEmail: "ada@gmail.com" },
    });
  });

  it("rejects a malformed personal email or a Dartmouth address", () => {
    for (const answer of ["ada.gmail.com", "ada@gmail", "ada@dartmouth.edu", "ada@dali.dartmouth.edu", "a b@gmail.com"]) {
      const res = interpretProfileForm({ "profile.personalEmail": answer });
      expect(res).toEqual({ ok: false, error: expect.stringMatching(/after Dartmouth/) });
    }
  });

  it("rejects a NetID that is a student ID number or an email", () => {
    for (const answer of ["100123456", "ada@dartmouth.edu", "f00 abc"]) {
      expect(interpretProfileForm({ "profile.collegeId": answer })).toEqual({
        ok: false,
        error: expect.stringMatching(/NetID/),
      });
    }
  });

  it("rejects a phone number without enough digits or with letters", () => {
    for (const answer of ["555-1234", "call me", "603-555-01234567890"]) {
      expect(interpretProfileForm({ "profile.phoneNumber": answer })).toEqual({
        ok: false,
        error: expect.stringMatching(/area code/),
      });
    }
  });

  it("rejects a LinkedIn answer that isn't a profile link", () => {
    expect(interpretProfileForm({ "profile.linkedinUrl": "https://example.com/me" })).toEqual({
      ok: false,
      error: expect.stringMatching(/LinkedIn/),
    });
  });

  it("rejects a class year more than ten years back or eight ahead", () => {
    expect(interpretProfileForm({ "profile.classYear": "2015" }, NOW)).toEqual({
      ok: false,
      error: "Class year must be between 2016 and 2034.",
    });
    expect(interpretProfileForm({ "profile.classYear": "2035" }, NOW).ok).toBe(false);
    expect(interpretProfileForm({ "profile.classYear": "2030" }, NOW)).toEqual({ ok: true, update: { classYear: 2030 } });
  });

  it("rejects a birthday in the future or one that makes the member under 13 or over 100", () => {
    for (const answer of ["2027-01-01", "2020-05-05", "1900-01-01"]) {
      expect(interpretProfileForm({ "profile.birthday": answer }, NOW)).toEqual({
        ok: false,
        error: expect.stringMatching(/Check your birthday/),
      });
    }
    expect(interpretProfileForm({ "profile.birthday": "2007-06-09" }, NOW).ok).toBe(true);
  });

  it("splits a major answer listing more than one into the majors list", () => {
    const res = interpretProfileForm({ "profile.major": "Computer Science, Studio Art" });
    expect(res).toEqual({
      ok: true,
      update: { majors: ["Computer Science", "Studio Art"], major: "Computer Science, Studio Art" },
    });
  });
});

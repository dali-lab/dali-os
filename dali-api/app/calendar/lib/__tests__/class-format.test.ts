import { describe, it, expect } from "vitest";
import {
  xHourEventTitle,
  normalizeCourseNumber,
  formatCourseTitle,
  formatCourseLocation,
  dayNames,
  timeRange,
  meetingLine,
  classRowSummary,
  shortDate,
  dateRange,
} from "../class-format";

describe("normalizeCourseNumber", () => {
  it("strips leading zeros", () => {
    expect(normalizeCourseNumber("052")).toBe("52");
    expect(normalizeCourseNumber("001")).toBe("1");
    expect(normalizeCourseNumber("010")).toBe("10");
  });

  it("leaves decimals and suffixes intact", () => {
    expect(normalizeCourseNumber("32.16")).toBe("32.16");
    expect(normalizeCourseNumber("89")).toBe("89");
  });

  it("is idempotent", () => {
    expect(normalizeCourseNumber(normalizeCourseNumber("052"))).toBe("52");
  });
});

describe("formatCourseTitle", () => {
  it("joins subject, number, and title with an em dash", () => {
    expect(
      formatCourseTitle({ subject: "COSC", number: "052", title: "Full-Stack Web Development" }),
    ).toBe("COSC 52 Full-Stack Web Development");
  });

  it("omits an empty title cleanly", () => {
    expect(formatCourseTitle({ subject: "COSC", number: "1", title: "" })).toBe("COSC 1");
  });
});

describe("formatCourseLocation", () => {
  it("joins building and room", () => {
    expect(formatCourseLocation({ building: "Kemeny Hall", room: "008" })).toBe("Kemeny Hall 008");
    expect(formatCourseLocation({ building: "Engineering & CS Center", room: "008" })).toBe(
      "Engineering & CS Center 008",
    );
  });

  it("tolerates a missing half", () => {
    expect(formatCourseLocation({ building: "Kemeny Hall", room: null })).toBe("Kemeny Hall");
    expect(formatCourseLocation({ building: "", room: "008" })).toBe("008");
    expect(formatCourseLocation({ building: null, room: null })).toBe("");
  });
});

describe("schedule copy", () => {
  it("names days in week order", () => {
    expect(dayNames([5, 1, 3])).toBe("Mon, Wed, Fri");
  });

  it("states am or pm once when both ends share it", () => {
    expect(timeRange(610, 675)).toBe("10:10 to 11:15 am");
    expect(timeRange(735, 785)).toBe("12:15 to 1:05 pm");
  });

  it("states both halves when a range crosses noon", () => {
    expect(timeRange(690, 755)).toBe("11:30 am to 12:35 pm");
  });

  it("adds the room after the time when there is one", () => {
    expect(meetingLine({ days: [4], startMin: 735, endMin: 785 }, "Kemeny 007")).toBe(
      "Thu 12:15 to 1:05 pm · Kemeny 007",
    );
    expect(meetingLine({ days: [2, 4], startMin: 865, endMin: 975 })).toBe("Tue, Thu 2:25 to 4:15 pm");
  });

  it("summarizes a class row with the x-hour day last", () => {
    expect(
      classRowSummary([
        { kind: "xhour", days: [4], startMin: 735, endMin: 785 },
        { kind: "main", days: [1, 3, 5], startMin: 610, endMin: 675 },
      ]),
    ).toBe("Mon, Wed, Fri 10:10 to 11:15 am, X-hour Thu");
  });

  it("formats dates from ISO day strings", () => {
    expect(shortDate("2027-01-05T05:00:00Z")).toBe("Jan 5");
    expect(dateRange("2027-01-11", "2027-03-05")).toBe("Jan 11 to Mar 5");
  });
});

describe("xHourEventTitle", () => {
  it("uses the short course code so the X-hour label isn't cut off", () => {
    expect(xHourEventTitle({ title: "COSC 52 Full-Stack Web Development", subject: "COSC", courseNumber: "052" })).toBe("COSC 52 · X-hour");
  });

  it("falls back to the class name for a class added by hand", () => {
    expect(xHourEventTitle({ title: "Independent Study", subject: null, courseNumber: null })).toBe("Independent Study · X-hour");
  });
});

import { describe, it, expect } from "vitest";
import {
  birthdayFromParts,
  birthdayInputValue,
  birthdayLongLabel,
  birthdayTextToIso,
  formatBirthday,
  formatBirthdayDigits,
  isoToBirthdayText,
} from "../birthday";

describe("formatBirthday", () => {
  it("spells out a stored birthday in UTC, not the viewer's zone", () => {
    const out = formatBirthday("2003-04-11T00:00:00.000Z");
    expect(out).toMatch(/April/);
    expect(out).toMatch(/11/);
    expect(out).toMatch(/2003/);
  });

  it("is null for nothing or an unreadable date", () => {
    expect(formatBirthday(null)).toBeNull();
    expect(formatBirthday("")).toBeNull();
    expect(formatBirthday("not a date")).toBeNull();
  });
});

describe("birthdayInputValue", () => {
  it("gives the stored date as YYYY-MM-DD", () => {
    expect(birthdayInputValue("2003-04-11T00:00:00.000Z")).toBe("2003-04-11");
    expect(birthdayInputValue("2003-04-11")).toBe("2003-04-11");
  });

  it("is empty for nothing or an unreadable date", () => {
    expect(birthdayInputValue(null)).toBe("");
    expect(birthdayInputValue("")).toBe("");
    expect(birthdayInputValue("nope")).toBe("");
  });
});

describe("birthdayFromParts", () => {
  it("builds an ISO date from real parts", () => {
    expect(birthdayFromParts(4, 11, 2003)).toBe("2003-04-11");
  });

  it("rejects days a month doesn't have", () => {
    expect(birthdayFromParts(2, 30, 2003)).toBeNull();
    expect(birthdayFromParts(4, 31, 2003)).toBeNull();
  });

  it("allows Feb 29 only in a leap year", () => {
    expect(birthdayFromParts(2, 29, 2004)).toBe("2004-02-29");
    expect(birthdayFromParts(2, 29, 2003)).toBeNull();
  });

  it("follows the century rule: 2000 is a leap year, 1900 and 2100 are not", () => {
    expect(birthdayFromParts(2, 29, 2000)).toBe("2000-02-29");
    expect(birthdayFromParts(2, 29, 1900)).toBeNull();
    expect(birthdayFromParts(2, 29, 2100)).toBeNull();
  });

  it("rejects years outside 1900 to 2100 and non-integers", () => {
    expect(birthdayFromParts(1, 1, 1899)).toBeNull();
    expect(birthdayFromParts(1, 1, 2101)).toBeNull();
    expect(birthdayFromParts(1.5, 1, 2000)).toBeNull();
  });
});

describe("formatBirthdayDigits", () => {
  it("masks digits as MM/DD/YYYY while typing", () => {
    expect(formatBirthdayDigits("0")).toBe("0");
    expect(formatBirthdayDigits("04")).toBe("04");
    expect(formatBirthdayDigits("041")).toBe("04/1");
    expect(formatBirthdayDigits("0411")).toBe("04/11");
    expect(formatBirthdayDigits("04112")).toBe("04/11/2");
    expect(formatBirthdayDigits("04112003")).toBe("04/11/2003");
  });

  it("drops non-digits and anything past eight digits", () => {
    expect(formatBirthdayDigits("04/11/2003")).toBe("04/11/2003");
    expect(formatBirthdayDigits("041120039")).toBe("04/11/2003");
    expect(formatBirthdayDigits("ab")).toBe("");
  });
});

describe("birthdayTextToIso", () => {
  it("reads the masked form", () => {
    expect(birthdayTextToIso("04/11/2003")).toBe("2003-04-11");
  });

  it("reads pasted US dates with one-digit parts and other separators", () => {
    expect(birthdayTextToIso("4/11/2003")).toBe("2003-04-11");
    expect(birthdayTextToIso("4-1-2003")).toBe("2003-04-01");
    expect(birthdayTextToIso(" 4.1.2003 ")).toBe("2003-04-01");
  });

  it("reads ISO dates and bare eight digits", () => {
    expect(birthdayTextToIso("2003-04-11")).toBe("2003-04-11");
    expect(birthdayTextToIso("04112003")).toBe("2003-04-11");
  });

  it("returns null for partial or impossible dates", () => {
    expect(birthdayTextToIso("04/11/20")).toBeNull();
    expect(birthdayTextToIso("13/01/2003")).toBeNull();
    expect(birthdayTextToIso("")).toBeNull();
  });
});

describe("isoToBirthdayText and birthdayLongLabel", () => {
  it("shows a stored date in the field's format", () => {
    expect(isoToBirthdayText("2003-04-11")).toBe("04/11/2003");
    expect(isoToBirthdayText("2003-04-11T00:00:00.000Z")).toBe("04/11/2003");
  });

  it("shows nothing for an empty or malformed value", () => {
    expect(isoToBirthdayText(null)).toBe("");
    expect(isoToBirthdayText("")).toBe("");
    expect(isoToBirthdayText("April 11")).toBe("");
  });

  it("spells out the date under the field", () => {
    expect(birthdayLongLabel("2003-04-11")).toBe("April 11, 2003");
  });
});

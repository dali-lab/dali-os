import { describe, expect, it } from "vitest";
import { HIRING_APPLICANT_USER_SELECT, HIRING_STAFF_USER_SELECT } from "~/hiring/lib/user-shapes";

describe("hiring user shapes", () => {
  it("send an applicant as an id and a name only", () => {
    expect(Object.keys(HIRING_APPLICANT_USER_SELECT).sort()).toEqual(["firstName", "id", "lastName"]);
  });

  it("send a reviewer or interviewer as a name card, without the stored photo key", () => {
    expect(Object.keys(HIRING_STAFF_USER_SELECT).sort()).toEqual(["daliEmail", "firstName", "id", "lastName"]);
  });

  it.each(["walletPassSecret", "phoneNumber", "birthday", "ethnicity", "personalEmail", "email", "netId", "nameOnFile"])(
    "never select %s",
    (field) => {
      expect(field in HIRING_APPLICANT_USER_SELECT).toBe(false);
      expect(field in HIRING_STAFF_USER_SELECT).toBe(false);
    },
  );
});

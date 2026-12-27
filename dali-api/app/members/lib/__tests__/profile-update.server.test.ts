import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/geocode.server", () => ({ geocodePlace: vi.fn() }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/places/cities.server", () => ({ getCity: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { geocodePlace } from "~/lib/geocode.server";
import { emit } from "~/lib/events/emit.server";
import { getCity } from "~/lib/places/cities.server";
import { isCore } from "~/lib/roles";
import { updateProfileFields } from "../profile-update.server";

const db = prisma as any;
const written = () => db.user.update.mock.calls[0][0].data;
const opts = { allowNetId: true };

beforeEach(() => {
  vi.clearAllMocks();
  (prisma as any).$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  db.user.findUnique.mockResolvedValue({ currentLocation: null });
  db.user.update.mockResolvedValue({});
  vi.mocked(isCore).mockResolvedValue(false);
});

describe("fields the membership status is worked out from", () => {
  const alum = {
    classYear: 2020,
    netId: "f00alum",
    membershipStatus: "Alumni",
    membershipStatusOverride: null,
    graduatedAt: null,
    dartmouthIsAlum: null,
    dartmouthIsStudent: null,
    dartmouthAffiliation: null,
    dartmouthDepartmentClass: null,
  };
  const active = { ...alum, classYear: 2099, netId: null, membershipStatus: "Active" };

  it.each([[2099], [""]])("stops an alum setting their own class year to %s", async (classYear) => {
    db.user.findUnique.mockResolvedValue(alum);
    await expect(updateProfileFields("u1", { classYear }, opts)).rejects.toMatchObject({
      field: "classYearLocked",
      status: 400,
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("treats a member whose class has graduated as an alum before the sync has run", async () => {
    db.user.findUnique.mockResolvedValue({ ...alum, membershipStatus: "Active" });
    await expect(updateProfileFields("u1", { classYear: 2099 }, opts)).rejects.toMatchObject({
      field: "classYearLocked",
    });
  });

  it("lets an alum correct their class year to another graduated year", async () => {
    db.user.findUnique.mockResolvedValue(alum);
    await updateProfileFields("u1", { classYear: 2019 }, opts);
    expect(written()).toEqual({ classYear: 2019 });
  });

  it("lets an alum whose status does not rest on class year change it", async () => {
    db.user.findUnique.mockResolvedValue({ ...alum, dartmouthIsAlum: true });
    await updateProfileFields("u1", { classYear: 2099 }, opts);
    expect(written()).toEqual({ classYear: 2099 });
  });

  it("stops an alum setting or changing their own NetID", async () => {
    for (const row of [alum, { ...alum, netId: null }]) {
      db.user.findUnique.mockResolvedValue(row);
      await expect(updateProfileFields("u1", { netId: "f00kid" }, opts)).rejects.toMatchObject({
        field: "netIdLocked",
      });
    }
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("stops a current member changing a NetID that is already set, but lets them add one", async () => {
    db.user.findUnique.mockResolvedValue({ ...active, netId: "f00old" });
    await expect(updateProfileFields("u1", { netId: "f00new" }, opts)).rejects.toMatchObject({
      field: "netIdLocked",
    });
    db.user.findUnique.mockResolvedValue(active);
    await updateProfileFields("u1", { netId: "f00new", classYear: 2100 }, opts);
    expect(written()).toEqual({ netId: "f00new", classYear: 2100 });
  });

  it("accepts a save that repeats the stored values", async () => {
    db.user.findUnique.mockResolvedValue(alum);
    await updateProfileFields("u1", { netId: "F00ALUM", classYear: "2020", hometown: "Hanover" }, opts);
    expect(written()).toEqual({ netId: "f00alum", classYear: 2020, hometown: "Hanover" });
    expect(isCore).not.toHaveBeenCalled();
  });

  it("lets Core change both for a member", async () => {
    db.user.findUnique.mockResolvedValue(alum);
    vi.mocked(isCore).mockResolvedValue(true);
    const request = new Request("http://x/members/u1");
    await updateProfileFields("u1", { netId: "f00new", classYear: 2099 }, { ...opts, actorId: "core-1", request });
    expect(isCore).toHaveBeenCalledWith("core-1", request);
    expect(written()).toEqual({ netId: "f00new", classYear: 2099 });
  });
});

describe("validation", () => {
  it("needs both names when either is given", async () => {
    await expect(updateProfileFields("u1", { firstName: "Ada" }, opts)).rejects.toMatchObject({
      field: "name",
      status: 400,
    });
    await expect(
      updateProfileFields("u1", { firstName: "Ada", lastName: "  " }, opts),
    ).rejects.toMatchObject({ field: "name" });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("rejects an unknown timezone and clears on empty", async () => {
    await expect(updateProfileFields("u1", { timeZone: "Mars/Olympus" }, opts)).rejects.toMatchObject({
      field: "timeZone",
    });
    await updateProfileFields("u1", { timeZone: "" }, opts);
    expect(written()).toEqual({ timeZone: null });
  });

  it("rejects a malformed personal email", async () => {
    await expect(updateProfileFields("u1", { personalEmail: "ada.example.edu" }, opts)).rejects.toMatchObject({
      field: "personalEmail",
    });
  });

  it("rejects a Dartmouth address as the personal email and lowercases a good one", async () => {
    await expect(updateProfileFields("u1", { personalEmail: "ada@dartmouth.edu" }, opts)).rejects.toMatchObject({
      field: "personalEmail",
    });
    await updateProfileFields("u1", { personalEmail: " Ada@Gmail.com " }, opts);
    expect(written()).toEqual({ personalEmail: "ada@gmail.com" });
  });

  it("names a personal email already on another account", async () => {
    db.user.update.mockRejectedValue({ code: "P2002", meta: { target: ["personalEmail"] } });
    await expect(updateProfileFields("u1", { personalEmail: "ada@gmail.com" }, opts)).rejects.toMatchObject({
      field: "personalEmailTaken",
      status: 409,
    });
  });

  it("stores the bare GitHub username from a link and rejects an invalid one", async () => {
    await updateProfileFields("u1", { githubUsername: "https://github.com/ada-l" }, opts);
    expect(written()).toEqual({ githubUsername: "ada-l" });
    await expect(updateProfileFields("u1", { githubUsername: "Ada Lovelace" }, opts)).rejects.toMatchObject({
      field: "githubUsername",
      status: 400,
    });
  });

  it("normalizes LinkedIn and personal site links and rejects bad ones", async () => {
    await updateProfileFields("u1", { linkedinUrl: "linkedin.com/in/ada-l", personalSite: "ada.dev" }, opts);
    expect(written()).toEqual({ linkedinUrl: "https://www.linkedin.com/in/ada-l/", personalSite: "https://ada.dev" });
    await expect(updateProfileFields("u1", { linkedinUrl: "ada" + "/x" }, opts)).rejects.toMatchObject({
      field: "linkedinUrl",
    });
    await expect(updateProfileFields("u1", { personalSite: "not a site" }, opts)).rejects.toMatchObject({
      field: "personalSite",
    });
  });

  it("rejects a phone number without an area code", async () => {
    await expect(updateProfileFields("u1", { phoneNumber: "555-1234" }, opts)).rejects.toMatchObject({
      field: "phoneNumber",
    });
  });

  it("rejects a NetID that isn't shaped like one", async () => {
    await expect(updateProfileFields("u1", { netId: "100123456" }, opts)).rejects.toMatchObject({
      field: "netIdFormat",
    });
  });

  it("clears the checked fields on empty", async () => {
    await updateProfileFields("u1", { githubUsername: " ", phoneNumber: "", linkedinUrl: "", personalSite: "" }, opts);
    expect(written()).toEqual({ githubUsername: null, phoneNumber: null, linkedinUrl: null, personalSite: null });
  });

  it("lowercases the preferred email, rejects malformed, clears on empty", async () => {
    await updateProfileFields("u1", { preferredEmail: " Ada@Example.EDU " }, opts);
    expect(written()).toEqual({ preferredEmail: "ada@example.edu" });
    await expect(
      updateProfileFields("u1", { preferredEmail: "ada.example.edu" }, opts),
    ).rejects.toMatchObject({ status: 400 });
    db.user.update.mockClear();
    await updateProfileFields("u1", { preferredEmail: "" }, opts);
    expect(written()).toEqual({ preferredEmail: null });
  });

  it("accepts class years 1900 to 2100 as numbers or strings", async () => {
    for (const bad of ["1899", 2101, "20x8", 2020.5]) {
      await expect(updateProfileFields("u1", { classYear: bad }, opts)).rejects.toMatchObject({
        field: "classYear",
      });
    }
    const out = await updateProfileFields("u1", { classYear: "2028" }, opts);
    expect(written()).toEqual({ classYear: 2028 });
    expect(out.updated).toEqual({ classYear: 2028 });
    db.user.update.mockClear();
    await updateProfileFields("u1", { classYear: "" }, opts);
    expect(written()).toEqual({ classYear: null });
  });

  it("stores the birthday at UTC midnight and rejects bad dates", async () => {
    const out = await updateProfileFields("u1", { birthday: "1815-12-10" }, opts);
    expect(written().birthday.toISOString()).toBe("1815-12-10T00:00:00.000Z");
    expect(out.updated.birthday).toBe("1815-12-10");
    await expect(updateProfileFields("u1", { birthday: "nope" }, opts)).rejects.toMatchObject({
      field: "birthday",
    });
  });
});

describe("patch semantics", () => {
  it("leaves undefined fields alone and clears empty strings", async () => {
    await updateProfileFields("u1", { pronouns: "", hometown: " Hanover " }, opts);
    expect(written()).toEqual({ pronouns: null, hometown: "Hanover" });
  });

  it("skips the write for an empty patch", async () => {
    expect(await updateProfileFields("u1", {}, opts)).toEqual({ updated: {} });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("normalizes the handle and clears it when empty", async () => {
    await updateProfileFields("u1", { handle: " Ada_L! " }, opts);
    expect(written()).toEqual({ handle: "ada_l" });
    db.user.update.mockClear();
    await updateProfileFields("u1", { handle: "  " }, opts);
    expect(written()).toEqual({ handle: null });
  });

  it("lowercases the NetID only when allowed, and ignores it otherwise", async () => {
    await updateProfileFields("u1", { netId: "F00ADA" }, opts);
    expect(written()).toEqual({ netId: "f00ada" });
    db.user.update.mockClear();
    const out = await updateProfileFields("u1", { netId: "F00ADA", hometown: "Hanover" }, { allowNetId: false });
    expect(written()).toEqual({ hometown: "Hanover" });
    expect(out.updated).toEqual({ hometown: "Hanover" });
  });
});

describe("location pin", () => {
  it("does not look up or geocode when currentLocation is not in the patch", async () => {
    await updateProfileFields("u1", { hometown: "Hanover" }, opts);
    expect(db.user.findUnique).not.toHaveBeenCalledWith({ where: { id: "u1" }, select: { currentLocation: true } });
    expect(geocodePlace).not.toHaveBeenCalled();
  });

  it("geocodes only when the text changed", async () => {
    db.user.findUnique.mockResolvedValue({ currentLocation: "Hanover, NH" });
    await updateProfileFields("u1", { currentLocation: "Hanover, NH" }, opts);
    expect(geocodePlace).not.toHaveBeenCalled();
    expect(written()).toEqual({ currentLocation: "Hanover, NH" });
  });

  it("stores coordinates on change and clears them when removed", async () => {
    vi.mocked(geocodePlace).mockResolvedValue({ lat: 43.7, lng: -72.3 } as never);
    await updateProfileFields("u1", { currentLocation: "Hanover, NH" }, opts);
    expect(written()).toMatchObject({ currentLocationLat: 43.7, currentLocationLng: -72.3 });

    db.user.update.mockClear();
    vi.mocked(geocodePlace).mockClear();
    db.user.findUnique.mockResolvedValue({ currentLocation: "Hanover, NH" });
    await updateProfileFields("u1", { currentLocation: "" }, opts);
    expect(geocodePlace).not.toHaveBeenCalled();
    expect(written()).toMatchObject({
      currentLocation: null,
      currentLocationLat: null,
      currentLocationLng: null,
    });
  });
});

describe("structured location", () => {
  const brooklyn = {
    geonameId: 5110302,
    name: "Brooklyn",
    region: "New York",
    country: "United States",
    lat: 40.6501,
    lng: -73.9496,
    label: "Brooklyn, New York, United States",
  };

  it("takes everything from the picked city and skips the geocoder", async () => {
    vi.mocked(getCity).mockReturnValue(brooklyn as never);
    const out = await updateProfileFields(
      "u1",
      { currentLocation: "whatever was typed", currentLocationGeonameId: "5110302" },
      opts,
    );
    expect(getCity).toHaveBeenCalledWith(5110302);
    expect(geocodePlace).not.toHaveBeenCalled();
    expect(written()).toEqual({
      currentLocation: "Brooklyn, New York, United States",
      currentLocationLat: 40.6501,
      currentLocationLng: -73.9496,
      currentLocationCity: "Brooklyn",
      currentLocationRegion: "New York",
      currentLocationCountry: "United States",
      currentLocationGeonameId: 5110302,
    });
    expect(out.updated.currentLocation).toBe("Brooklyn, New York, United States");
  });

  it("stores no region for a city without one", async () => {
    vi.mocked(getCity).mockReturnValue({ ...brooklyn, region: "" } as never);
    await updateProfileFields("u1", { currentLocation: "x", currentLocationGeonameId: "5110302" }, opts);
    expect(written().currentLocationRegion).toBeNull();
  });

  it("geocodes free text and fills the parts from the address", async () => {
    vi.mocked(getCity).mockReturnValue(null);
    vi.mocked(geocodePlace).mockResolvedValue({
      lat: 1,
      lng: 2,
      city: "Hanover",
      region: "New Hampshire",
      country: "United States",
    });
    await updateProfileFields(
      "u1",
      { currentLocation: "Hanover NH", currentLocationGeonameId: "" },
      opts,
    );
    expect(geocodePlace).toHaveBeenCalledWith("Hanover NH");
    expect(written()).toEqual({
      currentLocation: "Hanover NH",
      currentLocationLat: 1,
      currentLocationLng: 2,
      currentLocationCity: "Hanover",
      currentLocationRegion: "New Hampshire",
      currentLocationCountry: "United States",
      currentLocationGeonameId: null,
    });
  });

  it("ignores a geoname id that is not in the city list", async () => {
    vi.mocked(getCity).mockReturnValue(null);
    vi.mocked(geocodePlace).mockResolvedValue(null);
    await updateProfileFields("u1", { currentLocation: "Nowhere", currentLocationGeonameId: "999" }, opts);
    expect(geocodePlace).toHaveBeenCalled();
    expect(written()).toMatchObject({ currentLocationLat: null, currentLocationGeonameId: null });
  });

  it("clears every location column when the field is emptied", async () => {
    await updateProfileFields("u1", { currentLocation: "", currentLocationGeonameId: "5110302" }, opts);
    expect(getCity).not.toHaveBeenCalled();
    expect(written()).toEqual({
      currentLocation: null,
      currentLocationLat: null,
      currentLocationLng: null,
      currentLocationCity: null,
      currentLocationRegion: null,
      currentLocationCountry: null,
      currentLocationGeonameId: null,
    });
  });

  it("leaves the structured columns alone when the saved text is posted back unchanged", async () => {
    db.user.findUnique.mockResolvedValue({ currentLocation: "Hanover, NH" });
    await updateProfileFields("u1", { currentLocation: "Hanover, NH" }, opts);
    expect(written()).toEqual({ currentLocation: "Hanover, NH" });
  });
});

describe("unique violations", () => {
  const adapterError = (index: string) => ({
    code: "P2002",
    meta: { modelName: "User", driverAdapterError: { cause: { constraint: { index } } } },
  });

  it("names a taken handle for adapter-shaped and target-shaped errors", async () => {
    db.user.update.mockRejectedValue(adapterError("User_handle_key"));
    await expect(updateProfileFields("u1", { handle: "ada" }, opts)).rejects.toMatchObject({
      field: "handle",
      status: 409,
    });
    db.user.update.mockRejectedValue({ code: "P2002", meta: { target: ["handle"] } });
    await expect(updateProfileFields("u1", { handle: "ada" }, opts)).rejects.toMatchObject({
      field: "handle",
    });
  });

  it("names a taken NetID, not the handle", async () => {
    db.user.update.mockRejectedValue(adapterError("User_netId_key"));
    await expect(updateProfileFields("u1", { netId: "f00ada" }, opts)).rejects.toMatchObject({
      field: "netId",
    });
  });

  it("reports other unique violations generically and rethrows everything else", async () => {
    db.user.update.mockRejectedValue({ code: "P2002", meta: {} });
    await expect(updateProfileFields("u1", { hometown: "x" }, opts)).rejects.toMatchObject({ field: "unique" });
    db.user.update.mockRejectedValue(new Error("db down"));
    await expect(updateProfileFields("u1", { hometown: "x" }, opts)).rejects.toThrow("db down");
  });
});

describe("majors and minors", () => {
  it("saves trimmed, deduplicated lists and keeps the legacy major in sync", async () => {
    await updateProfileFields(
      "u1",
      { majors: [" Computer Science ", "computer science", "Studio Art", ""], minors: ["Economics"] },
      opts,
    );
    expect(written()).toEqual({
      majors: ["Computer Science", "Studio Art"],
      major: "Computer Science, Studio Art",
      minors: ["Economics"],
    });
  });

  it("clears the legacy major when the list is emptied", async () => {
    await updateProfileFields("u1", { majors: [] }, opts);
    expect(written()).toEqual({ majors: [], major: null });
  });

  it("rejects more than four entries or an entry over 60 characters", async () => {
    await expect(updateProfileFields("u1", { majors: ["a", "b", "c", "d", "e"] }, opts)).rejects.toMatchObject({
      field: "study",
    });
    await expect(updateProfileFields("u1", { minors: ["x".repeat(61)] }, opts)).rejects.toMatchObject({
      field: "study",
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });
});

describe("alumni profile fields", () => {
  it("saves outsideOfWork and the topic list, trimmed and deduplicated", async () => {
    await updateProfileFields(
      "u1",
      { outsideOfWork: "  Climbing  ", askMeAbout: [" Grad school ", "grad  school", "", "Startups"] },
      opts,
    );
    expect(written()).toEqual({ outsideOfWork: "Climbing", askMeAbout: ["Grad school", "Startups"] });
  });

  it("rejects too many topics, a long topic and long free text", async () => {
    const many = Array.from({ length: 11 }, (_, i) => `topic ${i}`);
    await expect(updateProfileFields("u1", { askMeAbout: many }, opts)).rejects.toMatchObject({ field: "askMeAbout" });
    await expect(updateProfileFields("u1", { askMeAbout: ["x".repeat(41)] }, opts)).rejects.toMatchObject({
      field: "askMeAbout",
    });
    await expect(updateProfileFields("u1", { outsideOfWork: "y".repeat(301) }, opts)).rejects.toMatchObject({
      field: "textLength",
    });
    await expect(updateProfileFields("u1", { funFact: "y".repeat(301) }, opts)).rejects.toMatchObject({
      field: "textLength",
    });
    expect(db.user.update).not.toHaveBeenCalled();
  });

  it("saves a lab greeting and rejects one over 140 characters", async () => {
    await expect(updateProfileFields("u1", { labGreeting: "y".repeat(141) }, opts)).rejects.toMatchObject({
      message: "Keep your lab greeting under 140 characters.",
    });
    expect(db.user.update).not.toHaveBeenCalled();
    await updateProfileFields("u1", { labGreeting: "  Hey! Good to see you  " }, opts);
    expect(written()).toEqual({ labGreeting: "Hey! Good to see you" });
  });

  it("maps open-to keys onto their columns and ignores keys left out", async () => {
    await updateProfileFields(
      "u1",
      { openTo: { coffeeChats: false, mentoring: true, speaking: false, portfolioReviews: true } },
      opts,
    );
    expect(written()).toEqual({
      openToCoffeeChats: false,
      openToMentoring: true,
      openToSpeaking: false,
      openToPortfolioReviews: true,
    });
  });
});

describe("member.profile.updated", () => {
  const request = new Request("http://x");

  it("emits the changed field names, never values, attributed to the editor", async () => {
    await updateProfileFields("u1", { pronouns: "she/her", birthday: "2000-02-03" }, { allowNetId: false, actorId: "admin", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "member.profile.updated",
      entityId: "u1",
      actor: { kind: "member", userId: "admin" },
      data: { fields: ["pronouns", "birthday"] },
      request,
    });
  });

  it("attributes a self edit to the member when no actor is given", async () => {
    await updateProfileFields("u1", { hometown: "Hanover" }, { allowNetId: false });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ actor: { kind: "member", userId: "u1" } });
  });

  it("emits nothing when every submitted value already matches", async () => {
    db.user.findUnique.mockResolvedValue({ pronouns: "she/her", askMeAbout: ["Rust"], birthday: new Date("2000-02-03T00:00:00Z") });
    await updateProfileFields("u1", { pronouns: "she/her", askMeAbout: ["Rust"], birthday: "2000-02-03" }, opts);
    expect(db.user.update).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("names only the fields whose value changed", async () => {
    db.user.findUnique.mockResolvedValue({ pronouns: "she/her", hometown: "Hanover" });
    await updateProfileFields("u1", { pronouns: "she/her", hometown: "Boston" }, opts);
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({ data: { fields: ["hometown"] } });
  });

  it("emits nothing for an empty patch", async () => {
    await updateProfileFields("u1", {}, { allowNetId: false });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when validation fails", async () => {
    await expect(updateProfileFields("u1", { timeZone: "Mars/Olympus" }, opts)).rejects.toMatchObject({ field: "timeZone" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the write hits a unique violation", async () => {
    db.user.update.mockRejectedValue({ code: "P2002", meta: { target: ["handle"] } });
    await expect(updateProfileFields("u1", { handle: "ada" }, opts)).rejects.toBeTruthy();
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { user: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn().mockResolvedValue({}) } };
    await updateProfileFields("u1", { hometown: "Hanover" }, { allowNetId: false }, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.user.update).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

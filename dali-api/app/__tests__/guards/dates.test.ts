import { describe, expect, it } from "vitest";
import { appFilesWithText } from "./lib/source";

/** A format of the page's own: a locale call, an Intl formatter, or formatInTimeZone with its options spelled out. en-CA makes a key, not words. */
const OWN_FORMAT = /\.toLocale(?:Date|Time)String\(|new Intl\.DateTimeFormat\((?!"en-CA")|formatInTimeZone\(|\.toLocaleString\([^)]*\b(?:month|weekday|day|hour|dateStyle|timeStyle):/;
/** A term spelled out from its parts. */
const OWN_TERM = /["'`>](?:Winter|Spring|Summer|Fall)["'`][^\n]*["'`](?:Winter|Spring|Summer|Fall)["'`]|["'`](?:Winter|Spring|Summer|Fall) \$\{/;

const OWN: Record<string, string> = {
  "activities/mechanics/scavenger-hunt.tsx": "a game's own clock",
  "ask/components/AskPanel.tsx": "the hour a limit ends, in the reader's own time zone",
  "booking/components/LinkEditor.tsx": "a calendar's month",
  "calendar/components/AgendaView.tsx": "a calendar's day headers",
  "calendar/components/MiniMonth.tsx": "a calendar's month",
  "calendar/components/WeekGrid.tsx": "a calendar's day headers",
  "community/routes/community.gallery.tsx": "a month alone",
  "components/slides/live/PresenterView.tsx": "a presenter's clock",
  "education/components/manage/CurriculumJourneyPanel.tsx": "a month alone",
  "hiring/components/lead-cycle/InterviewCoverage.tsx": "a grid's headers",
  "partners/routes/core.partners.applications.$id.tsx": "the date as Core typed it, for an email",
  "rooms/routes/rooms.tsx": "a grid's headers",
  "routes/stories.tsx": "a month alone",
  "signing/routes/core.agreements.$id.tsx": "a signed document's own date",
};

const pages = appFilesWithText(/\.tsx$/);

describe("dates on a page", () => {
  it("come from app/lib/display.ts, not a format of the page's own", () => {
    expect(pages.filter(({ src }) => OWN_FORMAT.test(src)).map(({ f }) => f), "Use a format from app/lib/display.ts.").toEqual(Object.keys(OWN));
  });

  it.each(["d.toLocaleDateString()", 'new Intl.DateTimeFormat("en-US", { month: "short" })', 'formatInTimeZone(at, tz, { hour: "numeric" })', 'd.toLocaleString("en-US", {\n  month: "short",\n})'])(
    "are caught when written as %s",
    (source) => expect(source).toMatch(OWN_FORMAT),
  );

  it.each(['formatDateShort(at, tz)', "count.toLocaleString()", 'new Intl.DateTimeFormat("en-CA", { timeZone })', 'cents.toLocaleString("en-US", { style: "currency" })'])(
    "are let through as %s",
    (source) => expect(source).not.toMatch(OWN_FORMAT),
  );
});

describe("terms", () => {
  it("are named only by app/lib/terms.shared.ts", () => {
    const named = appFilesWithText(/\.tsx?$/, /^lib\/terms\.shared\.ts$/).filter(({ src }) => OWN_TERM.test(src));
    expect(named.map(({ f }) => f), "Use termCodeLabel or termSeason.").toEqual([]);
    expect('season === "F" ? "Fall" : "Spring"').toMatch(OWN_TERM);
    expect("`Fall ${year}`").toMatch(OWN_TERM);
    expect('"Applications for Fall open soon"').not.toMatch(OWN_TERM);
  });
});

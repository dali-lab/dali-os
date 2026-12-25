import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const APP = resolve(__dirname, "../..");

function pages(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return pages(rel);
    return /\.tsx$/.test(name) ? [rel] : [];
  });
}

describe("dates on a page", () => {
  it("come from app/lib/display.ts, not a format of the page's own", () => {
    const found = pages().filter((f) => /\.toLocale(Date|Time)String\(/.test(readFileSync(join(APP, f), "utf8")));
    // A month alone, a grid's keys and headers, a presenter's clock and a signed document's own date.
    expect(found.sort()).toEqual([
      "community/routes/community.gallery.tsx",
      "components/slides/live/PresenterView.tsx",
      "education/components/manage/CurriculumJourneyPanel.tsx",
      "hiring/components/lead-cycle/InterviewCoverage.tsx",
      "rooms/routes/rooms.tsx",
      "routes/stories.tsx",
      "signing/routes/core.agreements.$id.tsx",
    ]);
  });
});

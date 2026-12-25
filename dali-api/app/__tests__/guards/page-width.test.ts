import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_CSS } from "./lib/contrast";

const APP = resolve(__dirname, "../..");

// A chrome with its own frame, a certificate, a dialog-like editor column, and the agenda.
const OWN_COLUMN = [
  "calendar/components/AgendaView.tsx",
  "components/InstructorChrome.tsx",
  "education/routes/certificates.$certificateId.tsx",
  "hiring/components/RubricDetail.tsx",
];

function sources(dir = ""): string[] {
  return readdirSync(join(APP, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (name === "__tests__" || name === "generated" || /\.test\.tsx?$/.test(name)) return [];
    if (statSync(join(APP, rel)).isDirectory()) return sources(rel);
    return /\.tsx$/.test(name) ? [rel] : [];
  });
}

describe("page width", () => {
  it("has one reading width, 720px", () => {
    expect(APP_CSS).toMatch(/--container-reading: 720px;/);
  });

  it("is full, or max-w-reading: no page centers a column of its own width", () => {
    const centered = /"[^"\n]*(\bmx-auto\b[^"\n]*\bmax-w-[2-7]xl\b|\bmax-w-[2-7]xl\b[^"\n]*\bmx-auto\b)[^"\n]*"/;
    const found = sources().filter((f) => !f.startsWith("components/home/landing") && centered.test(readFileSync(join(APP, f), "utf8")));
    expect(found.sort()).toEqual(OWN_COLUMN);
  });
});

import { describe, expect, it } from "vitest";
import { PARTNER_STATUS_MEANING } from "~/partners/components/org/OrgStatusPill";
import { STAGE_TONE } from "~/partners/lib/partner-home";
import { DELIBS_COLUMN_MEANING, REVIEW_STATUS_TONES, STATUS_TONES } from "~/hiring/lib/labels";
import { HIRING_STATUS } from "~/hiring/lib/portal-cycle-card";
import { STATUS_DOT, STATUS_WORDS, type StatusMeaning } from "~/lib/status-meaning";
import { TASK_STATUS_MEANING } from "~/projects/progress/PropertyChip";
import { APP_CSS, contrast, over, token, type Mode } from "./lib/contrast";
import { appFilesWithText } from "./lib/source";

const MEANINGS = Object.keys(STATUS_DOT) as StatusMeaning[];
const FILES = appFilesWithText();
const offenders = (re: RegExp) => FILES.filter(({ src }) => re.test(src)).map(({ f }) => f);

describe.each(["light", "dark"] as Mode[])("the status tag in %s", (mode) => {
  it.each(["os-bg", "os-card", "os-raised"])("reads on %s: every dot at 3:1 and the name at 4.5:1", (ground) => {
    const tag = mode === "light" ? token("os-tag", mode) : over([255, 255, 255], 0.09, token(ground, mode));
    for (const m of MEANINGS)
      expect(contrast(token(`os-dot-${m}`, mode), tag), m).toBeGreaterThanOrEqual(3);
    expect(contrast(token("os-fg", mode), tag)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("one meaning per word", () => {
  it("in progress is teal and in review is amber on every board", () => {
    expect(TASK_STATUS_MEANING.InProgress).toBe("active");
    expect(REVIEW_STATUS_TONES.inProgress).toBe("active");
    expect(TASK_STATUS_MEANING.InReview).toBe("waiting");
    expect(STATUS_TONES.UnderReview).toBe("waiting");
    expect(HIRING_STATUS.Pending.dot).toBe("waiting");
  });

  it("accepted, rejected and interview match between partners, hiring and delibs", () => {
    expect([STAGE_TONE.Accepted, HIRING_STATUS.Accepted.dot, DELIBS_COLUMN_MEANING.Accept]).toEqual(["done", "done", "done"]);
    expect([STAGE_TONE.Rejected, HIRING_STATUS.Rejected.dot, DELIBS_COLUMN_MEANING.Reject]).toEqual(["stopped", "stopped", "stopped"]);
    expect([STAGE_TONE.Interview, HIRING_STATUS.InterviewScheduled.dot, DELIBS_COLUMN_MEANING.Interview]).toEqual(["queued", "queued", "queued"]);
  });
});

describe("the shared word list", () => {
  const words: Record<string, StatusMeaning> = STATUS_WORDS;
  const pairs = FILES.flatMap(({ f, src }) => [
    ...[...src.matchAll(/<Pill dot="(\w+)"[^>]*>\s*([^<{]+?)\s*<\/Pill>/g)].map((m) => ({ f, word: m[2], dot: m[1] })),
    ...[...src.matchAll(/label: "([^"]+)", (?:dot|tone): "(\w+)"/g)].map((m) => ({ f, word: m[1], dot: m[2] })),
    ...[...src.matchAll(/(?:dot|tone): "(\w+)", label: "([^"]+)"/g)].map((m) => ({ f, word: m[2], dot: m[1] })),
  ]);

  it("a listed word always wears its own dot", () => {
    const adminTones: Record<string, StatusMeaning> = { ok: "done", warn: "waiting", bad: "stopped", idle: "unset" };
    expect(pairs.length).toBeGreaterThan(40);
    const wrong = pairs.filter(({ word, dot }) => words[word] && words[word] !== (adminTones[dot] ?? dot));
    expect(wrong).toEqual([]);
  });

  it("the old words for in review, needs changes and live stay gone", () => {
    const old = /["'>](Under review|Pending review|Waiting for review|Waiting on (review|approval)|Ready for review|Needs review|Changes requested|Rescinded|Didn't send|Sign-ups open)["'<]/;
    const readsOldLinks = ["projects/lib/showcase-filter.ts"];
    expect(offenders(old)).toEqual(readsOldLinks);
    expect(offenders(/<Pill[^>]*>\s*(Published|Completed)\s*<|(dot|tone): "done", label: "(Published|Completed)"/)).toEqual([]);
  });
});

describe("old status looks", () => {
  it("a partner's status is a meaning, and no dot takes the section color", () => {
    expect(PARTNER_STATUS_MEANING).toEqual({ Active: "active", Prospect: "queued", Dormant: "waiting", Past: "unset" });
    const partners = FILES.filter(({ f }) => f.startsWith("partners/components/org/"));
    expect(partners.length).toBeGreaterThan(5);
    expect(partners.filter(({ src }) => /DotPill|dot="bg-|: "bg-os-accent"/.test(src)).map(({ f }) => f)).toEqual([]);
  });

  it("a status Pill takes a dot. A tone is a named one, and never sits with a dot", () => {
    const uiPill = FILES.filter(({ src }) => /import \{[^}]*\bPill\b[^}]*\} from ["']~\/components\/ui\/Pill["']/.test(src));
    expect(uiPill.length).toBeGreaterThan(50);
    const pills = uiPill.flatMap(({ f, src }) => [...src.matchAll(/<Pill\s[^>]*>/g)].map((m) => ({ f, tag: m[0] })));
    expect(pills.filter(({ tag }) => /\s(size|outline)[=\s>]/.test(tag) || (/\stone=/.test(tag) && /\sdot=/.test(tag))).map(({ f }) => f)).toEqual([]);
  });

  it("only a column's tint colors a board header, and cards have no stripe", () => {
    expect(APP_CSS).not.toMatch(/--os-status-\w+-(header|dot)/);
    expect(offenders(/--os-status-\w+-header|os-board-title|accentEdge|headerStyle/)).toEqual([]);
    expect(offenders(/data-tint=/)).toEqual(["components/board/KanbanBoard.tsx"]);
  });

  it("every board column comes from the shared column", () => {
    expect(offenders(/<KanbanBoard[<\s]/).length).toBeGreaterThan(5);
    const own = FILES.filter(({ src }) => /KanbanColumn</.test(src) && /className: [^\n]*(bg-os-|rounded-)/.test(src));
    expect(own.map(({ f }) => f)).toEqual([]);
  });

  it("only the parts that take a tone paint one", () => {
    expect(offenders(/os-tone|toneClass\(/)).toEqual([
      "components/ui/Card.tsx",
      "components/ui/Pill.tsx",
      "components/ui/ToggleChip.tsx",
      "components/ui/tone.ts",
    ]);
    expect(offenders(/os-needs-look/)).toEqual(["components/board/BoardCard.tsx", "projects/progress/views/ListView.tsx"]);
  });

  it("no small label wears a colored wash to say its state", () => {
    const isWash = (cls: string) =>
      /(^|\s)bg-(os-(green|amber|red)|destructive)\/\d+(\s|$)/.test(cls) &&
      /(^|\s)py-(0\.5|px)(\s|$)/.test(cls) &&
      /(^|\s)rounded/.test(cls);
    const found = FILES.filter(({ src }) => [...src.matchAll(/["'`]([^"'`\n]*)["'`]/g)].some((m) => isWash(m[1])));
    expect(found.map(({ f }) => f)).toEqual([]);
  });
});

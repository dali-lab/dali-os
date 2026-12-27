// Enhance's server-side verification pass (specs/meeting-notes-model.md §2):
// "prompt rules alone are not a guard." Pure and DB-free on purpose — the
// caller (api.ai.meeting-notes.enhance.ts) resolves the roster and transcript
// lines first, so this is unit-testable without mocking Prisma.
//
// NEVER log the plan's text or the transcript lines — only counts.

import type {
  EnhanceActionItem,
  EnhanceBlockInsertOp,
  EnhanceBlockOp,
  EnhancePlan,
  EnhanceVerified,
  SnapshotBlock,
} from "~/components/meeting-recorder/enhance-plan";
import { firstNameOf, isNearName, normalizeName } from "~/calendar/lib/meeting-terms";

export type VerifyTranscriptLine = { at: number; text: string; channel?: "mic" | "call" };
export type VerifyRosterUser = { userId: string; name: string };

const CITE_TOLERANCE_SECONDS = 2;
const CONTENT_WORD_RE = /[a-z']{4,}/g;
// How many lines on either side of a cited line count as "near" it when
// looking for the spoken owner's first name (fix for owners getting matched
// to the wrong roster member, specs/meeting-notes-model.md §6).
const OWNER_EVIDENCE_WINDOW = 2;

// Common 4+ letter words that carry no topical meaning — excluded so the
// content-word overlap check isn't satisfied by filler alone.
const STOPWORDS = new Set([
  "that",
  "this",
  "with",
  "from",
  "have",
  "were",
  "they",
  "there",
  "about",
  "which",
  "would",
  "could",
  "should",
  "into",
  "your",
  "their",
  "been",
  "when",
  "what",
  "than",
  "then",
  "also",
  "just",
  "only",
  "over",
  "some",
  "such",
  "will",
  "each",
  "these",
  "those",
  "where",
  "while",
  "after",
  "before",
  "between",
  "because",
  "through",
  "during",
  "under",
  "again",
  "both",
  "same",
  "other",
  "most",
  "very",
  "here",
]);

function contentWords(text: string): Set<string> {
  const words = text.toLowerCase().match(CONTENT_WORD_RE) ?? [];
  return new Set(words.filter((w) => !STOPWORDS.has(w)));
}

function termsOf(text: string): Set<string> {
  return new Set([...contentWords(text), ...(text.match(NUMBER_RE) ?? [])]);
}

/** The one cite worth showing: its line shares the most words and numbers with `terms`. Ties go to the earlier cite in the list. */
function bestCite(terms: Set<string>, cites: number[], matchedLines: VerifyTranscriptLine[]): number[] {
  let best = -1;
  let bestScore = -1;
  matchedLines.forEach((line, i) => {
    const score = [...termsOf(line.text)].filter((t) => terms.has(t)).length;
    if (score > bestScore) [best, bestScore] = [i, score];
  });
  return best < 0 ? [] : [cites[best]!];
}

const isOpeningSummary = (block: EnhanceBlockInsertOp) => block.type === "paragraph" && block.after === null && !block.under;

function hasOverlap(a: Set<string>, b: Set<string>): boolean {
  for (const w of a) if (b.has(w)) return true;
  return false;
}

const NUMBER_RE = /\d[\d.,:%$]*/g;

// Numbers count alongside content words because the detail an expand adds is
// often just a figure ("budget" -> "budget $40k"), which CONTENT_WORD_RE misses.
function addedTerms(text: string, original: string): Set<string> {
  const before = contentWords(original);
  for (const n of original.match(NUMBER_RE) ?? []) before.add(n);
  const added = new Set<string>();
  for (const w of contentWords(text)) if (!before.has(w)) added.add(w);
  for (const n of text.match(NUMBER_RE) ?? []) if (!before.has(n)) added.add(n);
  return added;
}

/** Drops cites that aren't within CITE_TOLERANCE_SECONDS of any transcript
 *  line; returns the surviving cites plus how many were dropped. */
function filterCites(
  cites: number[] | undefined,
  lines: VerifyTranscriptLine[],
): { cites: number[]; dropped: number; matchedLines: VerifyTranscriptLine[] } {
  const kept: number[] = [];
  const matchedLines: VerifyTranscriptLine[] = [];
  let dropped = 0;
  for (const cite of cites ?? []) {
    const match = lines.find((l) => Math.abs(l.at - cite) <= CITE_TOLERANCE_SECONDS);
    if (match) {
      kept.push(cite);
      matchedLines.push(match);
    } else {
      dropped++;
    }
  }
  return { cites: kept, dropped, matchedLines };
}

/**
 * Matches a model-provided owner name to a roster user id. Roster names are
 * fuller than what the model may echo back (spec example: "Ada L" for "Ada
 * Lovelace"), so an exact match is tried first, then first-name + initial.
 */
export function matchRosterOwner(ownerName: string, roster: VerifyRosterUser[]): string | null {
  const norm = ownerName.trim().toLowerCase();
  if (!norm) return null;

  const exact = roster.find((r) => r.name.trim().toLowerCase() === norm);
  if (exact) return exact.userId;

  const nameTokens = norm.split(/\s+/);
  const [first, second] = nameTokens;
  if (!first) return null;

  const loose = roster.find((r) => {
    const rTokens = r.name.trim().toLowerCase().split(/\s+/);
    if (rTokens[0] !== first) return false;
    if (!second) return true;
    const rSecond = rTokens[1] ?? "";
    return rSecond.startsWith(second) || second.startsWith(rSecond);
  });
  return loose?.userId ?? null;
}

/** Whether `firstName` appears in a cited line's own text or in the
 *  OWNER_EVIDENCE_WINDOW lines on either side of it, within `allLines`
 *  (reference equality — `matchedLines` entries come straight out of
 *  `allLines` via `filterCites`). */
function ownerNameHasEvidence(
  firstName: string,
  matchedLines: VerifyTranscriptLine[],
  allLines: VerifyTranscriptLine[],
): boolean {
  const needle = normalizeName(firstName);
  if (!needle) return false;
  for (const line of matchedLines) {
    const idx = allLines.indexOf(line);
    const start = Math.max(0, idx - OWNER_EVIDENCE_WINDOW);
    const end = Math.min(allLines.length, idx + OWNER_EVIDENCE_WINDOW + 1);
    for (let i = start; i < end; i++) {
      if (normalizeName(allLines[i]!.text).includes(needle)) return true;
    }
  }
  return false;
}

/** Whether `heard` is somebody else's actual name, on the roster or among the known names. */
function namesSomeoneElse(heard: string, owner: string, roster: VerifyRosterUser[], knownNames: readonly string[]): boolean {
  return heard !== owner && [...roster.map((r) => r.name), ...knownNames].some((name) => firstNameOf(name) === heard);
}

/** Whether `heard` sounds like `owner` and like nobody else on the roster. */
function soundsOnlyLike(heard: string, owner: string, roster: VerifyRosterUser[]): boolean {
  return isNearName(heard, owner) && roster.every((r) => firstNameOf(r.name) === owner || !isNearName(heard, firstNameOf(r.name)));
}

/**
 * Resolves an action item's owner name to a roster user id and requires
 * evidence beyond the name match itself (owners were getting substituted
 * with the wrong roster member, specs/meeting-notes-model.md §6): either the
 * owner's first name appears near one of the item's cited lines, or every
 * cited line is on the "mic" channel (the recorder's own mic) and the
 * matched user is the recorder. A corrected spelling also counts when the
 * name as heard is near a cited line. Without any of these, the match is dropped —
 * `ownerUserId` stays null but `ownerName` is kept for the "no match on the
 * roster" helper text.
 */
function verifyActionItem(
  item: EnhanceActionItem,
  lines: VerifyTranscriptLine[],
  roster: VerifyRosterUser[],
  recorderUserId: string | null,
  knownNames: readonly string[],
): { item: EnhanceActionItem; droppedCites: number; unmatchedOwner: boolean } {
  const { cites, dropped, matchedLines } = filterCites(item.cites, lines);
  let ownerUserId: string | null = null;
  let unmatchedOwner = false;
  if (item.ownerName) {
    const candidate = matchRosterOwner(item.ownerName, roster);
    if (!candidate) {
      unmatchedOwner = true;
    } else {
      const firstName = item.ownerName.trim().split(/\s+/)[0] ?? "";
      const allMic = matchedLines.length > 0 && matchedLines.every((l) => l.channel === "mic");
      const heard = firstNameOf(item.ownerHeard ?? "");
      const owner = firstNameOf(item.ownerName);
      const hasEvidence =
        !(heard && namesSomeoneElse(heard, owner, roster, knownNames)) &&
        (ownerNameHasEvidence(firstName, matchedLines, lines) ||
          (allMic && candidate === recorderUserId) ||
          (soundsOnlyLike(heard, owner, roster) && ownerNameHasEvidence(heard, matchedLines, lines)));
      if (hasEvidence) {
        ownerUserId = candidate;
      } else {
        unmatchedOwner = true;
      }
    }
  }
  return {
    item: { ...item, cites: bestCite(termsOf(item.text), cites, matchedLines), ownerUserId },
    droppedCites: dropped,
    unmatchedOwner,
  };
}

/**
 * Verifies a model-generated EnhancePlan against the real transcript and
 * roster: drops cites that don't land on a real line, drops inserted blocks
 * that end up with no surviving citation or no shared content word with what
 * they cite, turns an expand back into a keep when it adds nothing new or
 * nothing its cited lines support, and resolves owner names to roster user ids. Returns a new plan
 * safe to store and show — nothing past this point is trusted model output.
 */
export function verifyEnhancePlan(
  plan: EnhancePlan,
  lines: VerifyTranscriptLine[],
  roster: VerifyRosterUser[],
  recorderUserId: string | null = null,
  snapshot: readonly SnapshotBlock[] = [],
  knownNames: readonly string[] = [],
): { plan: EnhancePlan; verified: EnhanceVerified } {
  let droppedCites = 0;
  let droppedBlocks = 0;
  let unmatchedOwners = 0;
  const originalText = new Map(snapshot.map((b) => [b.id, b.text]));

  const blocks = plan.blocks.flatMap((block): EnhanceBlockOp[] => {
    if (block.op === "keep") return [block];

    if (block.op === "expand") {
      const { cites, dropped, matchedLines } = filterCites(block.cites, lines);
      droppedCites += dropped;
      const original = originalText.get(block.id);
      if (original === undefined) return [{ ...block, cites: bestCite(termsOf(block.text), cites, matchedLines) }];

      const added = addedTerms(block.text, original);
      if (added.size === 0) return [{ id: block.id, op: "keep" }];
      const citedTerms = new Set<string>();
      for (const line of matchedLines) {
        for (const w of contentWords(line.text)) citedTerms.add(w);
        for (const n of line.text.match(NUMBER_RE) ?? []) citedTerms.add(n);
      }
      if (!hasOverlap(added, citedTerms)) {
        droppedBlocks++;
        return [{ id: block.id, op: "keep" }];
      }
      return [{ ...block, cites: bestCite(added, cites, matchedLines) }];
    }

    // op === "insert"
    const { cites, dropped, matchedLines } = filterCites(block.cites, lines);
    droppedCites += dropped;
    if (cites.length === 0) {
      droppedBlocks++;
      return [];
    }
    const insertWords = contentWords(block.text);
    const citedWords = new Set<string>();
    for (const line of matchedLines) for (const w of contentWords(line.text)) citedWords.add(w);
    if (!hasOverlap(insertWords, citedWords)) {
      droppedBlocks++;
      return [];
    }
    return [{ ...block, cites: isOpeningSummary(block) ? [] : bestCite(termsOf(block.text), cites, matchedLines) }];
  });

  const actionItems = plan.actionItems.map((item) => {
    const { item: verified, droppedCites: itemDropped, unmatchedOwner } = verifyActionItem(
      item,
      lines,
      roster,
      recorderUserId,
      knownNames,
    );
    droppedCites += itemDropped;
    if (unmatchedOwner) unmatchedOwners++;
    return verified;
  });

  return {
    plan: { blocks, actionItems },
    verified: { droppedCites, droppedBlocks, unmatchedOwners },
  };
}
